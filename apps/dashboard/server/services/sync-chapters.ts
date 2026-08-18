import {
  chapters,
  mangaSources,
  normalizeChapterTitle,
  parseLanguageList,
  ChapterStatus,
  SyncStatus
} from '@skald-scan/shared'
import { and, eq, inArray } from 'drizzle-orm'

import { getSources } from '../utils/sources'
import { logger } from '../utils/logger'
import { dispatchSyncQueueMessage, type SyncQueueRuntimeEnv } from '../utils/sync-queue'
import { QueueRetryAfterError } from '../utils/queue-errors'
import {
  assertSourceRequestAllowed,
  createSourceRateLimitStore
} from '../utils/source-rate-limit'
import {
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
  findProcessingJobsForChapter,
  purgeChapterStorage,
  type SyncChaptersQueueMessage
} from '../utils/storage'
import { useDrizzle } from '../utils/drizzle'
import { chapterSlotKey, decideChapterSlot } from '../utils/chapter-slot'

function occupantOf(row: {
  id: string
  status: string
  sourceId: string | null
  pagesCount: number | null
}) {
  return {
    id: row.id,
    status: row.status,
    sourceId: row.sourceId,
    pagesCount: row.pagesCount
  }
}

export async function handleSyncChapters(
  message: SyncChaptersQueueMessage,
  env: SyncQueueRuntimeEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, {
    type: 'sync-chapters',
    mangaId: message.mangaId
  }))) {
    return
  }

  const db = useDrizzle(env.DB)
  const rateLimitStore = createSourceRateLimitStore(env.CACHE)

  try {
    await assertSourceRequestAllowed(message.sourceId, rateLimitStore)

    const sourceRow = await db.select({
      languages: mangaSources.languages,
      lastMetadataRefreshAt: mangaSources.lastMetadataRefreshAt
    })
      .from(mangaSources)
      .where(and(
        eq(mangaSources.mangaId, message.mangaId),
        eq(mangaSources.sourceId, message.sourceId)
      ))
      .get()

    // Prefer persisted language config; otherwise use source-aware defaults
    // (EN-only scrapers must not inherit DEFAULT_LANGUAGES [en,fr,es,pt]).
    const configuredLanguages = sourceRow?.languages
      ? parseLanguageList(safeJsonParse(sourceRow.languages))
      : [...(getSources().describe(message.sourceId).defaultLanguages)]

    const { data: allChapters, total } = await getSources().listing({
      sourceId: message.sourceId,
      listingId: message.sourceMangaId
    }).chapters({
      language: configuredLanguages,
      includeUnavailable: true
    })

    // Load chapters for this source (idempotency) and for the whole manga
    // (cross-source dedupe by chapterNumber + language).
    const [existingForSource, existingForManga] = await Promise.all([
      db.select({
        id: chapters.id,
        sourceChapterId: chapters.sourceChapterId
      })
        .from(chapters)
        .where(and(
          eq(chapters.mangaId, message.mangaId),
          eq(chapters.sourceId, message.sourceId)
        ))
        .all(),
      db.select({
        id: chapters.id,
        chapterNumber: chapters.chapterNumber,
        language: chapters.language,
        status: chapters.status,
        sourceId: chapters.sourceId,
        pagesCount: chapters.pagesCount
      })
        .from(chapters)
        .where(eq(chapters.mangaId, message.mangaId))
        .all()
    ])

    const existingIds = new Set(
      existingForSource
        .filter(c => c.sourceChapterId !== null)
        .map(c => c.sourceChapterId as string)
    )

    // Covered = already have a usable row for this number+lang from any source.
    // Secondary source syncs must not clone Available/Processing chapters.
    const newSourceChapters = allChapters.filter((ch) => {
      if (existingIds.has(ch.id)) return false
      const key = chapterSlotKey(ch.chapterNumber, ch.language)
      const occupants = existingForManga
        .filter(c => chapterSlotKey(c.chapterNumber, c.language) === key)
        .map(occupantOf)
      return decideChapterSlot({ intent: 'cover', occupants, jobs: [] }).action === 'proceed'
    })

    const skippedDuplicates = allChapters.length - existingIds.size - newSourceChapters.length
    if (skippedDuplicates > 0) {
      logger.info('Skipped cross-source chapter duplicates', {
        mangaId: message.mangaId,
        sourceId: message.sourceId,
        skipped: skippedDuplicates
      })
    }

    // Build chapter records, filtering out invalid chapter numbers.
    const chapterRecords = newSourceChapters
      .filter(ch => Number.isFinite(ch.chapterNumber))
      .map((ch, index) => ({
        id: crypto.randomUUID(),
        mangaId: message.mangaId,
        title: normalizeChapterTitle(ch.chapterNumber, ch.title),
        chapterNumber: ch.chapterNumber,
        language: ch.language,
        pagesCount: ch.pagesCount,
        status: ch.isUnavailable ? ChapterStatus.Unavailable : ChapterStatus.Processing,
        scanlator: ch.scanlatorId,
        sourceId: message.sourceId,
        sourceChapterId: ch.id,
        sortOrder: index
      }))

    // Batch insert chapters (chunked to respect D1's 100 bound-parameter limit).
    // ~14 bound params/row × 6 rows = 84 (manga_dex_chapter_id is always null here).
    const CHAPTER_CHUNK_SIZE = 6
    for (let i = 0; i < chapterRecords.length; i += CHAPTER_CHUNK_SIZE) {
      const chunk = chapterRecords.slice(i, i + CHAPTER_CHUNK_SIZE)
      await db.insert(chapters).values(chunk).onConflictDoNothing({
        target: [chapters.sourceId, chapters.sourceChapterId]
      })
    }

    // Prune already-cloned Processing rows from this source when another source
    // already has the same chapter Available (cleans up pre-fix duplicates).
    const duplicateProcessingIds = existingForManga
      .filter((c) => {
        if (c.sourceId !== message.sourceId || c.status !== ChapterStatus.Processing) {
          return false
        }
        const key = chapterSlotKey(c.chapterNumber, c.language)
        const occupants = existingForManga
          .filter(other =>
            other.id !== c.id
            && other.sourceId !== message.sourceId
            && chapterSlotKey(other.chapterNumber, other.language) === key
          )
          .map(occupantOf)
        return decideChapterSlot({
          intent: 'fill',
          actingChapterId: c.id,
          occupants,
          jobs: []
        }).action === 'supersedeSibling'
      })
      .map(c => c.id)

    if (duplicateProcessingIds.length > 0) {
      for (let i = 0; i < duplicateProcessingIds.length; i += 50) {
        const chunk = duplicateProcessingIds.slice(i, i + 50)
        await db.update(chapters)
          .set({ status: ChapterStatus.Unavailable })
          .where(inArray(chapters.id, chunk))
      }
      await purgeChapterStorage(env, duplicateProcessingIds)
      logger.info('Pruned duplicate processing chapters', {
        mangaId: message.mangaId,
        sourceId: message.sourceId,
        pruned: duplicateProcessingIds.length
      })
    }

    // Enqueue page downloads for every chapter still awaiting pages.
    // status=Processing means the chapter row exists but its page images aren't
    // in R2 yet. True for scrapers (pagesCount=0 on list pages) AND for MangaDex-
    // like APIs that surface page counts up front (pagesCount>0, no images yet).
    const pendingDownloads = await db.select({
      id: chapters.id,
      sourceChapterId: chapters.sourceChapterId,
      chapterNumber: chapters.chapterNumber,
      language: chapters.language
    })
      .from(chapters)
      .where(and(
        eq(chapters.mangaId, message.mangaId),
        eq(chapters.sourceId, message.sourceId),
        eq(chapters.status, ChapterStatus.Processing)
      ))
      .all()

    // Re-check coverage after prune: never download a clone of an Available chapter.
    const stillAvailable = await db.select({
      id: chapters.id,
      chapterNumber: chapters.chapterNumber,
      language: chapters.language
    })
      .from(chapters)
      .where(and(
        eq(chapters.mangaId, message.mangaId),
        eq(chapters.status, ChapterStatus.Available)
      ))
      .all()

    const dispatchedFailures: Array<{ chapterId: string, error: string }> = []
    const toDownload = pendingDownloads.filter(ch => Boolean(ch.sourceChapterId))
    await Promise.all(toDownload
      .map(async (ch) => {
        const existingJobs = await findProcessingJobsForChapter(env.DB, ch.id)
        const key = chapterSlotKey(ch.chapterNumber, ch.language)
        const decision = decideChapterSlot({
          intent: 'fill',
          actingChapterId: ch.id,
          occupants: stillAvailable
            .filter(row => chapterSlotKey(row.chapterNumber, row.language) === key)
            .map(row => ({
              id: row.id,
              status: ChapterStatus.Available,
              sourceId: null,
              pagesCount: null
            })),
          jobs: existingJobs
        })

        switch (decision.action) {
          case 'skipConcurrent':
            logger.info('Skipping download dispatch; chapter already has active job', {
              chapterId: ch.id,
              mangaId: message.mangaId
            })
            return
          case 'supersedeSibling':
          case 'defer':
            return
          case 'proceed':
            break
          default: {
            const _exhaustive: never = decision
            throw new Error(`Unhandled chapter-slot decision: ${String(_exhaustive)}`)
          }
        }

        try {
          await dispatchSyncQueueMessage(env, {
            type: 'download-pages',
            jobId: crypto.randomUUID(),
            mangaId: message.mangaId,
            chapterId: ch.id,
            sourceId: message.sourceId,
            sourceChapterId: ch.sourceChapterId!
          })
        } catch (error) {
          const errorText = String(error)
          dispatchedFailures.push({ chapterId: ch.id, error: errorText })
          logger.warn('Page download dispatch failed for chapter', {
            chapterId: ch.id,
            sourceChapterId: ch.sourceChapterId,
            error: errorText
          })
        }
      }))

    // Soft-delete chapters that no longer exist remotely across ANY language.
    const sourceChapterIds = new Set(allChapters.map(ch => ch.id))
    const removedChapterIds = existingForSource
      .filter(c => c.sourceChapterId && !sourceChapterIds.has(c.sourceChapterId))
      .map(c => c.id)

    if (removedChapterIds.length > 0) {
      // Mark unavailable + reclaim R2 storage + hard-delete page rows.
      // Pages rows do not auto-cascade on status update, so purge explicitly.
      for (let i = 0; i < removedChapterIds.length; i += 50) {
        const chunk = removedChapterIds.slice(i, i + 50)
        await db.update(chapters)
          .set({ status: ChapterStatus.Unavailable })
          .where(inArray(chapters.id, chunk))
      }
      await purgeChapterStorage(env, removedChapterIds)
    }

    if (dispatchedFailures.length > 0) {
      const summary = `Failed to dispatch ${dispatchedFailures.length}/${toDownload.length} download jobs`
      await db.update(mangaSources)
        .set({
          syncStatus: SyncStatus.Error,
          lastError: summary,
          remoteChapterCount: total,
          lastSyncedAt: new Date()
        })
        .where(and(
          eq(mangaSources.mangaId, message.mangaId),
          eq(mangaSources.sourceId, message.sourceId)
        ))

      const failureError = new Error(summary)
      await failQueueJob(env.DB, message.jobId, failureError, {
        dispatchedFailures,
        newChapters: chapterRecords.length,
        skippedDuplicates: Math.max(0, skippedDuplicates),
        prunedDuplicates: duplicateProcessingIds.length
      })
      throw failureError
    }

    await db.update(mangaSources)
      .set({
        syncStatus: SyncStatus.Idle,
        remoteChapterCount: total,
        lastSyncedAt: new Date()
      })
      .where(and(
        eq(mangaSources.mangaId, message.mangaId),
        eq(mangaSources.sourceId, message.sourceId)
      ))

    await completeQueueJob(env.DB, message.jobId, {
      newChapters: chapterRecords.length,
      skippedDuplicates: Math.max(0, skippedDuplicates),
      prunedDuplicates: duplicateProcessingIds.length
    })
  } catch (error) {
    if (error instanceof QueueRetryAfterError) {
      // Release the job lock so claimQueueJob can re-claim on redelivery.
      // Without this, the row stays 'processing' and the retry silently no-ops.
      await failQueueJob(env.DB, message.jobId, error, {
        retryAfterSeconds: error.delaySeconds,
        retryReason: 'rate-limited'
      })
      throw error
    }

    // Dispatch-failure path already marked the source Error + failed the job.
    if (error instanceof Error && error.message.startsWith('Failed to dispatch ')) {
      throw error
    }

    await db.update(mangaSources)
      .set({ syncStatus: SyncStatus.Error, lastError: String(error) })
      .where(and(
        eq(mangaSources.mangaId, message.mangaId),
        eq(mangaSources.sourceId, message.sourceId)
      ))

    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}
