import {
  chapters,
  ChapterStatus,
  FULL_SOURCE_IDS,
  manga,
  mangaSources,
  normalizeChapterTitle,
  pages
} from '@skald-scan/shared'
import { and, between, count, eq, inArray } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { getSource } from '../../../utils/sources'
import {
  cancelQueueJob,
  findProcessingJobsForChapter,
  getDatabaseFromEvent,
  isJobClaimStale,
  purgeChapterStorage,
  readEventBody,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import { logger } from '../../../utils/logger'

type ExistingChapter = {
  id: string
  chapterNumber: number
  language: string | null
  status: string | null
  sourceId: string
  pagesCount: number | null
}

function chapterLangKey(chapterNumber: number, language: string | null | undefined): string {
  return `${chapterNumber}:${(language ?? 'en').toLowerCase()}`
}

async function countChapterPages(
  db: ReturnType<typeof useDrizzle>,
  chapterId: string
): Promise<number> {
  const row = await db.select({ c: count() })
    .from(pages)
    .where(eq(pages.chapterId, chapterId))
    .get()
  return Number(row?.c ?? 0)
}

/**
 * When sync-range targets a different source than a Processing chapter,
 * take over if pages are incomplete and/or the linked download job is stale.
 */
async function shouldTakeOverProcessingChapter(
  db: ReturnType<typeof useDrizzle>,
  database: ReturnType<typeof getDatabaseFromEvent>,
  existing: ExistingChapter,
  targetSourceId: string
): Promise<{ takeOver: boolean, cancelJobIds: string[] }> {
  if (existing.status !== ChapterStatus.Processing) {
    return { takeOver: true, cancelJobIds: [] }
  }

  if (existing.sourceId === targetSourceId) {
    const jobs = await findProcessingJobsForChapter(database, existing.id)
    return {
      takeOver: true,
      cancelJobIds: jobs.map(j => j.jobId)
    }
  }

  const pageRows = await countChapterPages(db, existing.id)
  const pagesIncomplete = pageRows === 0 || (existing.pagesCount ?? 0) === 0

  const jobs = await findProcessingJobsForChapter(database, existing.id)
  const cancelJobIds = jobs.map(j => j.jobId)
  const hasActiveFreshJob = jobs.some(j => !isJobClaimStale(j.claimedAt))
  const jobMissingOrStale = jobs.length === 0 || !hasActiveFreshJob

  // Other-source Processing: replace when pages aren't done, or the download job is gone/stale.
  const takeOver = pagesIncomplete || jobMissingOrStale

  return { takeOver, cancelJobIds: takeOver ? cancelJobIds : [] }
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
  }>(event)

  const sourceId = body?.sourceId
  if (!sourceId || typeof sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }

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

  // Reject metadata-only sources — only FULL sources can serve pages.
  if (!FULL_SOURCE_IDS.has(sourceId)) {
    throw createError({ statusCode: 400, statusMessage: `Source "${sourceId}" does not support page downloads` })
  }

  // Validate the sourceId is a registered provider.
  getSource(sourceId)

  const db = useDrizzle(event)
  const database = getDatabaseFromEvent(event)
  const queueEnv = getSyncQueueRuntimeEnvFromEvent(event)

  const mangaRow = await db.select({ id: manga.id })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const sourceRow = await db.select({
    id: mangaSources.id,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(mangaSources)
    .where(and(eq(mangaSources.mangaId, mangaId), eq(mangaSources.sourceId, sourceId)))
    .get()

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'Source not linked to this manga' })
  }

  const chaptersResult = await getSource(sourceId).getMangaChapters(sourceRow.sourceMangaId)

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
    const selectedRows = await db.select({
      id: chapters.id,
      chapterNumber: chapters.chapterNumber,
      language: chapters.language,
      status: chapters.status,
      sourceId: chapters.sourceId,
      pagesCount: chapters.pagesCount
    })
      .from(chapters)
      .where(and(
        eq(chapters.mangaId, mangaId),
        inArray(chapters.id, selectedChapterIds)
      ))
      .all() as ExistingChapter[]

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
    const rangeChapters = chaptersResult.data.filter((ch) => {
      if (ch.isUnavailable) return false
      if (selectedSet) return selectedSet.has(ch.chapterNumber)
      return ch.chapterNumber >= fromChapter && ch.chapterNumber <= toChapter
    })

    if (rangeChapters.length > 50) {
      throw createError({ statusCode: 400, statusMessage: 'Range too large: max 50 chapters per sync' })
    }

    fromChapter = rangeChapters.length
      ? Math.min(...rangeChapters.map(ch => ch.chapterNumber))
      : fromChapter
    toChapter = rangeChapters.length
      ? Math.max(...rangeChapters.map(ch => ch.chapterNumber))
      : toChapter

    const existingChapters = await db.select({
      id: chapters.id,
      chapterNumber: chapters.chapterNumber,
      language: chapters.language,
      status: chapters.status,
      sourceId: chapters.sourceId,
      pagesCount: chapters.pagesCount
    })
      .from(chapters)
      .where(and(eq(chapters.mangaId, mangaId), between(chapters.chapterNumber, fromChapter, toChapter)))
      .all() as ExistingChapter[]

    // Prefer Available rows for a number+lang; otherwise the first Processing/etc.
    const existingByKey = new Map<string, ExistingChapter>()
    for (const row of existingChapters) {
      const key = chapterLangKey(row.chapterNumber, row.language)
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
      const key = chapterLangKey(sourceChapter.chapterNumber, sourceChapter.language)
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
    let chapterId = existing?.id ?? crypto.randomUUID()
    let action: 'updated' | 'created' | 'replaced' = existing ? 'updated' : 'created'
    let cancelledJobs: string[] = []

    try {
      if (existing) {
        const decision = await shouldTakeOverProcessingChapter(
          db,
          database,
          existing,
          sourceId
        )

        if (
          existing.status === ChapterStatus.Processing
          && existing.sourceId !== sourceId
          && !decision.takeOver
        ) {
          skipped.push({
            chapterNumber: sourceChapter.chapterNumber,
            sourceChapterId: sourceChapter.id,
            reason: 'Chapter still downloading from another source (job active, pages in progress)'
          })
          continue
        }

        for (const jobId of decision.cancelJobIds) {
          const cancelResult = await cancelQueueJob(
            database,
            jobId,
            `Superseded by sync-range from source ${sourceId}`
          )
          if (cancelResult.ok) {
            cancelledJobs.push(jobId)
          }
        }

        if (existing.sourceId !== sourceId) {
          action = 'replaced'
        }

        await purgeChapterStorage(queueEnv, [chapterId])

        try {
          await db.update(chapters)
            .set({
              sourceId,
              sourceChapterId: sourceChapter.id,
              title: normalizeChapterTitle(sourceChapter.chapterNumber, sourceChapter.title),
              // Preserve selected-row language when syncing by chapter id; range sync retargets from source.
              language: selectedChapterIds
                ? (existing.language ?? sourceChapter.language)
                : sourceChapter.language,
              pagesCount: 0,
              status: ChapterStatus.Processing
            })
            .where(eq(chapters.id, chapterId))
        } catch {
          await db.update(chapters).set({ status: ChapterStatus.Unavailable }).where(eq(chapters.id, chapterId)).run()
          throw createError({ statusCode: 409, statusMessage: 'Chapter already linked to this source chapter' })
        }
      } else {
        const insertResult = await db.insert(chapters).values({
          id: chapterId,
          mangaId,
          chapterNumber: sourceChapter.chapterNumber,
          title: normalizeChapterTitle(sourceChapter.chapterNumber, sourceChapter.title),
          language: sourceChapter.language,
          sourceId,
          sourceChapterId: sourceChapter.id,
          status: ChapterStatus.Processing
        }).onConflictDoNothing({ target: [chapters.sourceId, chapters.sourceChapterId] })

        const rowsWritten = insertResult.meta?.rows_written ?? insertResult.meta?.changes ?? null
        if (rowsWritten === 0) {
          skipped.push({
            chapterNumber: sourceChapter.chapterNumber,
            sourceChapterId: sourceChapter.id,
            reason: 'Source chapter already linked to another chapter'
          })
          continue
        }
      }

      const jobId = crypto.randomUUID()

      await dispatchSyncQueueMessage(
        queueEnv,
        {
          type: 'download-pages',
          jobId,
          mangaId,
          chapterId,
          sourceId,
          sourceChapterId: sourceChapter.id
        }
      )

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
      // Best-effort revert: mark chapter Unavailable so it's visible as broken
      await db.update(chapters).set({ status: ChapterStatus.Unavailable }).where(eq(chapters.id, chapterId)).run()
      result.push({
        id: chapterId,
        chapterNumber: sourceChapter.chapterNumber,
        sourceId,
        action,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  return {
    queued: result.filter(r => !r.error).length,
    chapters: result,
    skipped
  }
})
