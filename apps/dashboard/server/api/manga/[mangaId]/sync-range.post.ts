import {
  ChapterStatus,
  isLanguageCode,
  normalizeChapterTitle
} from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  insertChapterIgnoreSourceConflict,
  listExistingChaptersByIds,
  listExistingChaptersInRange,
  markChapterUnavailable,
  updateChapterById,
  type ExistingChapterRow
} from '../../../queries/chapters'
import { findMangaId } from '../../../queries/manga'
import { countChapterPages } from '../../../queries/pages'
import { findLinkedSourceRow } from '../../../queries/sources'

import { getSources, isContentSource } from '../../../utils/sources'
import {
  cancelQueueJob,
  findProcessingJobsForChapter,
  getDatabaseFromEvent,
  purgeChapterStorage,
  readEventBody,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import { logger } from '../../../utils/logger'
import { chapterSlotKey, decideChapterSlot } from '../../../utils/chapter-slot'
import { selectPreferredSourceChaptersBySlot } from '../../../utils/chapter-dedupe'
import { admitDownloadWave } from '../../../utils/download-wave'

type ExistingChapter = ExistingChapterRow

function occupantOf(existing: ExistingChapter, pageRowCount?: number) {
  return {
    id: existing.id,
    status: existing.status,
    sourceId: existing.sourceId,
    pagesCount: existing.pagesCount,
    pageRowCount
  }
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const body = await readEventBody<{
    sourceId: string
    fromChapter?: number
    toChapter?: number
    chapterNumbers?: number[]
    chapterIds?: string[]
    language?: string
  }>(event)

  const sourceId = body?.sourceId
  if (!sourceId || typeof sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }

  const language = typeof body?.language === 'string' && isLanguageCode(body.language)
    ? body.language.toLowerCase()
    : null

  const selectedChapterIds = Array.isArray(body?.chapterIds)
    ? [...new Set(body.chapterIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : null

  const selectedNumbers = !selectedChapterIds && Array.isArray(body?.chapterNumbers)
    ? [...new Set(body.chapterNumbers.filter(
        (n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
      ))]
    : null

  let fromChapter: number
  let toChapter: number

  if (selectedChapterIds && selectedChapterIds.length > 0) {
    if (selectedChapterIds.length > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Too many chapters: max 50 per sync' })
    }
    // Bounds filled after DB lookup of selected rows.
    fromChapter = 0
    toChapter = 0
  } else if (selectedNumbers && selectedNumbers.length > 0) {
    if (selectedNumbers.length > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Too many chapters: max 50 per sync' })
    }
    fromChapter = Math.min(...selectedNumbers)
    toChapter = Math.max(...selectedNumbers)
  } else {
    fromChapter = body?.fromChapter as number
    toChapter = body?.toChapter as number

    if (typeof fromChapter !== 'number' || !Number.isFinite(fromChapter) || fromChapter < 0) {
      throw createError({ statusCode: 400, statusMessage: 'fromChapter must be a non-negative number' })
    }

    if (typeof toChapter !== 'number' || !Number.isFinite(toChapter) || toChapter < 0) {
      throw createError({ statusCode: 400, statusMessage: 'toChapter must be a non-negative number' })
    }

    if (fromChapter > toChapter) {
      throw createError({ statusCode: 400, statusMessage: 'fromChapter must be less than or equal to toChapter' })
    }
  }

  if (!isContentSource(sourceId)) {
    throw createError({ statusCode: 400, statusMessage: `Source "${sourceId}" does not support page downloads` })
  }

  const db = useDrizzle(event)
  const database = getDatabaseFromEvent(event)
  const queueEnv = getSyncQueueRuntimeEnvFromEvent(event)

  const mangaRow = await findMangaId(db, mangaId)

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const sourceRow = await findLinkedSourceRow(db, mangaId, sourceId)

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'Source not linked to this manga' })
  }

  const chaptersResult = await getSources().listing({
    sourceId,
    listingId: sourceRow.sourceMangaId
  }).chapters(language ? { language } : undefined)

  type WorkItem = {
    existing: ExistingChapter | null
    sourceChapter: (typeof chaptersResult.data)[number]
  }

  const workItems: WorkItem[] = []
  const skipped: Array<{
    chapterNumber: number
    sourceChapterId: string
    reason: string
  }> = []

  if (selectedChapterIds && selectedChapterIds.length > 0) {
    const selectedRows = await listExistingChaptersByIds(db, mangaId, selectedChapterIds)

    if (selectedRows.length === 0) {
      throw createError({ statusCode: 404, statusMessage: 'No selected chapters found for this manga' })
    }

    const availableSource = chaptersResult.data.filter(ch => !ch.isUnavailable)

    for (const row of selectedRows) {
      const sameNumber = availableSource.filter(ch => ch.chapterNumber === row.chapterNumber)
      const lang = (row.language ?? 'en').toLowerCase()
      const preferred = sameNumber.find(ch => (ch.language ?? 'en').toLowerCase() === lang)
        ?? sameNumber[0]

      if (!preferred) {
        skipped.push({
          chapterNumber: row.chapterNumber,
          sourceChapterId: '',
          reason: 'No matching chapter on selected source'
        })
        continue
      }

      workItems.push({ existing: row, sourceChapter: preferred })
    }
  } else {
    const selectedSet = selectedNumbers ? new Set(selectedNumbers) : null
    const rangeChapters = selectPreferredSourceChaptersBySlot(
      chaptersResult.data.filter((ch) => {
        if (ch.isUnavailable) return false
        if (language && (ch.language ?? 'en').toLowerCase() !== language) return false
        if (selectedSet) return selectedSet.has(ch.chapterNumber)
        return ch.chapterNumber >= fromChapter && ch.chapterNumber <= toChapter
      })
    )

    if (rangeChapters.length > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Range too large: max 50 chapters per sync' })
    }

    fromChapter = rangeChapters.length
      ? Math.min(...rangeChapters.map(ch => ch.chapterNumber))
      : fromChapter
    toChapter = rangeChapters.length
      ? Math.max(...rangeChapters.map(ch => ch.chapterNumber))
      : toChapter

    const existingChapters = await listExistingChaptersInRange(db, mangaId, fromChapter, toChapter)

    // Prefer Available rows for a number+lang; otherwise the first Processing/etc.
    const existingByKey = new Map<string, ExistingChapter>()
    for (const row of existingChapters) {
      const key = chapterSlotKey(row.chapterNumber, row.language)
      const current = existingByKey.get(key)
      if (!current) {
        existingByKey.set(key, row)
        continue
      }
      if (current.status !== ChapterStatus.Available && row.status === ChapterStatus.Available) {
        existingByKey.set(key, row)
      }
    }

    for (const sourceChapter of rangeChapters) {
      const key = chapterSlotKey(sourceChapter.chapterNumber, sourceChapter.language)
      workItems.push({
        existing: existingByKey.get(key) ?? null,
        sourceChapter
      })
    }
  }

  const result: Array<{
    id: string
    chapterNumber: number
    sourceId: string
    action: 'updated' | 'created' | 'replaced'
    cancelledJobs?: string[]
    error?: string
  }> = []

  for (const { existing, sourceChapter } of workItems) {
    const chapterId = existing?.id ?? crypto.randomUUID()
    let action: 'updated' | 'created' | 'replaced' = existing ? 'updated' : 'created'
    const cancelledJobs: string[] = []

    try {
      if (existing) {
        const pageRowCount
          = existing.status === ChapterStatus.Processing && existing.sourceId !== sourceId
            ? await countChapterPages(db, existing.id)
            : 0
        const jobs = existing.status === ChapterStatus.Processing
          ? await findProcessingJobsForChapter(database, existing.id)
          : []
        const decision = decideChapterSlot({
          intent: 'replace',
          actingChapterId: existing.id,
          targetSourceId: sourceId,
          occupants: [occupantOf(existing, pageRowCount)],
          jobs
        })

        if (decision.action === 'defer') {
          skipped.push({
            chapterNumber: sourceChapter.chapterNumber,
            sourceChapterId: sourceChapter.id,
            reason: 'Chapter still downloading from another source (job active, pages in progress)'
          })
          continue
        }

        for (const job of jobs) {
          const cancelResult = await cancelQueueJob(
            database,
            job.jobId,
            `Superseded by sync-range from source ${sourceId}`
          )
          if (cancelResult.ok) {
            cancelledJobs.push(job.jobId)
          }
        }

        if (existing.sourceId !== sourceId) {
          action = 'replaced'
        }

        await purgeChapterStorage(queueEnv, [chapterId])

        try {
          await updateChapterById(db, chapterId, {
            sourceId,
            sourceChapterId: sourceChapter.id,
            title: normalizeChapterTitle(sourceChapter.chapterNumber, sourceChapter.title),
            language: selectedChapterIds
              ? (existing.language ?? sourceChapter.language)
              : sourceChapter.language,
            pagesCount: 0,
            status: ChapterStatus.Pending,
            downloadAttemptCount: 0,
            nextAttemptAt: null
          })
        } catch {
          await markChapterUnavailable(db, chapterId)
          throw createError({ statusCode: 409, statusMessage: 'Chapter already linked to this source chapter' })
        }
      } else {
        const rowsWritten = await insertChapterIgnoreSourceConflict(db, {
          id: chapterId,
          mangaId,
          chapterNumber: sourceChapter.chapterNumber,
          title: normalizeChapterTitle(sourceChapter.chapterNumber, sourceChapter.title),
          language: sourceChapter.language,
          sourceId,
          sourceChapterId: sourceChapter.id,
          status: ChapterStatus.Pending
        })
        if (rowsWritten === 0) {
          skipped.push({
            chapterNumber: sourceChapter.chapterNumber,
            sourceChapterId: sourceChapter.id,
            reason: 'Source chapter already linked to another chapter'
          })
          continue
        }
      }

      if (cancelledJobs.length > 0) {
        logger.info('sync-range cancelled superseded download jobs', {
          mangaId,
          chapterId,
          sourceId,
          cancelledJobs
        })
      }

      result.push({
        id: chapterId,
        chapterNumber: sourceChapter.chapterNumber,
        sourceId,
        action,
        ...(cancelledJobs.length > 0 ? { cancelledJobs } : {})
      })
    } catch (error) {
      result.push({
        id: chapterId,
        chapterNumber: sourceChapter.chapterNumber,
        sourceId,
        action,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  const acceptedIds = result.filter(row => !row.error).map(row => row.id)
  const wave = acceptedIds.length > 0
    ? await admitDownloadWave(queueEnv, mangaId, {
        priorityChapterIds: acceptedIds
      })
    : { dispatched: 0, failures: [] }

  return {
    queued: acceptedIds.length,
    admitted: wave.dispatched,
    chapters: result,
    skipped
  }
})
