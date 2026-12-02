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
  readValidatedBody,
  requireEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import { logger } from '../../../utils/logger'
import { chapterSlotKey, decideChapterSlot } from '../../../utils/chapter-slot'
import { selectPreferredSourceChaptersBySlot } from '../../../utils/chapter-dedupe'
import { admitDownloadWave } from '../../../utils/download-wave'
import { SYNC_RANGE_MAX_CHAPTERS, syncRangeBodySchema } from '../../../schemas/body'

type ExistingChapter = ExistingChapterRow

type SourceChapterRef = {
  id: string
  title: string | null
  chapterNumber: number
  language: string
  pagesCount: number
  isUnavailable: boolean
  scanlatorId: string | null
  volume: string | null
  externalUrl: string | null
}

function hasLocalProvenance(row: ExistingChapter, sourceId: string): boolean {
  return row.sourceId === sourceId
    && typeof row.sourceChapterId === 'string'
    && row.sourceChapterId.length > 0
}

function canSkipRemoteListing(rows: ExistingChapter[], sourceId: string): boolean {
  return rows.length > 0 && rows.every(row => hasLocalProvenance(row, sourceId))
}

function sourceChapterFromExisting(row: ExistingChapter): SourceChapterRef {
  return {
    id: row.sourceChapterId as string,
    title: null,
    chapterNumber: row.chapterNumber,
    language: row.language ?? 'en',
    pagesCount: row.pagesCount ?? 0,
    isUnavailable: false,
    scanlatorId: null,
    volume: null,
    externalUrl: null
  }
}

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
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const body = await readValidatedBody(event, syncRangeBodySchema)

  const sourceId = body.sourceId
  const language = typeof body.language === 'string' && isLanguageCode(body.language)
    ? body.language.toLowerCase()
    : null

  const selectedChapterIds = body.chapterIds && body.chapterIds.length > 0
    ? [...new Set(body.chapterIds)]
    : null

  const selectedNumbers = !selectedChapterIds && body.chapterNumbers && body.chapterNumbers.length > 0
    ? [...new Set(body.chapterNumbers.filter(n => n >= 0))]
    : null

  let fromChapter: number
  let toChapter: number

  if (selectedChapterIds && selectedChapterIds.length > 0) {
    fromChapter = 0
    toChapter = 0
  } else if (selectedNumbers && selectedNumbers.length > 0) {
    fromChapter = Math.min(...selectedNumbers)
    toChapter = Math.max(...selectedNumbers)
  } else {
    fromChapter = body.fromChapter as number
    toChapter = body.toChapter as number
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

  type WorkItem = {
    existing: ExistingChapter | null
    sourceChapter: SourceChapterRef
  }

  const workItems: WorkItem[] = []
  const skipped: Array<{
    chapterNumber: number
    sourceChapterId: string
    reason: string
  }> = []

  const listingId = sourceRow.sourceMangaId

  async function listRemoteChapters(): Promise<SourceChapterRef[]> {
    const chaptersResult = await getSources().listing({
      sourceId,
      listingId
    }).chapters(language ? { language } : undefined)
    return chaptersResult.data
  }

  function existingBySlot(rows: ExistingChapter[]): Map<string, ExistingChapter> {
    const existingByKey = new Map<string, ExistingChapter>()
    for (const row of rows) {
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
    return existingByKey
  }

  if (selectedChapterIds && selectedChapterIds.length > 0) {
    const selectedRows = await listExistingChaptersByIds(db, mangaId, selectedChapterIds)

    if (selectedRows.length === 0) {
      throw createError({ statusCode: 404, statusMessage: 'No selected chapters found for this manga' })
    }

    if (canSkipRemoteListing(selectedRows, sourceId)) {
      for (const row of selectedRows) {
        workItems.push({ existing: row, sourceChapter: sourceChapterFromExisting(row) })
      }
    } else {
      const availableSource = (await listRemoteChapters()).filter(ch => !ch.isUnavailable)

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
    }
  } else {
    const selectedSet = selectedNumbers ? new Set(selectedNumbers) : null
    const existingChapters = await listExistingChaptersInRange(
      db,
      mangaId,
      fromChapter,
      toChapter,
      language
    )
    const localRows = selectedSet
      ? existingChapters.filter(row => selectedSet.has(row.chapterNumber))
      : existingChapters

    if (canSkipRemoteListing(localRows, sourceId)) {
      if (localRows.length > SYNC_RANGE_MAX_CHAPTERS) {
        throw createError({
          statusCode: 400,
          statusMessage: `Range too large: max ${SYNC_RANGE_MAX_CHAPTERS} chapters per sync`
        })
      }
      for (const row of localRows) {
        workItems.push({ existing: row, sourceChapter: sourceChapterFromExisting(row) })
      }
    } else {
      const rangeChapters = selectPreferredSourceChaptersBySlot(
        (await listRemoteChapters()).filter((ch) => {
          if (ch.isUnavailable) return false
          if (language && (ch.language ?? 'en').toLowerCase() !== language) return false
          if (selectedSet) return selectedSet.has(ch.chapterNumber)
          return ch.chapterNumber >= fromChapter && ch.chapterNumber <= toChapter
        })
      )

      if (rangeChapters.length > SYNC_RANGE_MAX_CHAPTERS) {
        throw createError({
          statusCode: 400,
          statusMessage: `Range too large: max ${SYNC_RANGE_MAX_CHAPTERS} chapters per sync`
        })
      }

      const existingByKey = existingBySlot(existingChapters)
      for (const sourceChapter of rangeChapters) {
        const key = chapterSlotKey(sourceChapter.chapterNumber, sourceChapter.language)
        workItems.push({
          existing: existingByKey.get(key) ?? null,
          sourceChapter
        })
      }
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

  type PendingWrite = {
    chapterId: string
    sourceChapter: SourceChapterRef
    existing: ExistingChapter | null
    action: 'updated' | 'created' | 'replaced'
    cancelledJobs: string[]
  }

  const pendingWrites: PendingWrite[] = []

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
      }

      pendingWrites.push({
        chapterId,
        sourceChapter,
        existing,
        action,
        cancelledJobs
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

  // Do not purge R2 on this request. download-pages deletes that chapter's
  // pages when it claims the Job (Workers subrequest budget; HTTP must return).
  for (const pending of pendingWrites) {
    const { chapterId, sourceChapter, existing, action, cancelledJobs } = pending
    try {
      if (existing) {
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
