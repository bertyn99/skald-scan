import {
  defaultLanguagesForSource,
  chapters,
  mangaSources,
  normalizeChapterTitle,
  parseLanguageList,
  ChapterStatus,
  SyncStatus
} from '@skald-scan/shared'
import { and, eq, inArray } from 'drizzle-orm'

import { getSource } from '../utils/sources'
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
  isJobClaimStale,
  purgeChapterStorage,
  type SyncChaptersQueueMessage
} from '../utils/storage'
import { useDrizzle } from '../utils/drizzle'

function chapterLangKey(chapterNumber: number, language: string | null | undefined): string {
  return `${chapterNumber}:${(language ?? 'en').toLowerCase()}`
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

    const source = getSource(message.sourceId)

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
      : defaultLanguagesForSource(message.sourceId)

    const { data: allChapters, total } = await source.getMangaChapters(
      message.sourceMangaId,
      {
        language: configuredLanguages,
        includeUnavailable: true
      }
    )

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
    const coveredKeys = new Set(
      existingForManga
        .filter(c =>
          c.status === ChapterStatus.Available
          || c.status === ChapterStatus.Processing
        )
        .map(c => chapterLangKey(c.chapterNumber, c.language))
    )

    const newSourceChapters = allChapters.filter((ch) => {
      if (existingIds.has(ch.id)) return false
      const key = chapterLangKey(ch.chapterNumber, ch.language)
      if (coveredKeys.has(key)) return false
      return true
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
    const availableKeys = new Set(
      existingForManga
        .filter(c =>
          c.status === ChapterStatus.Available
          && c.sourceId !== message.sourceId
        )
        .map(c => chapterLangKey(c.chapterNumber, c.language))
    )

    const duplicateProcessingIds = existingForManga
      .filter(c =>
        c.sourceId === message.sourceId
        && c.status === ChapterStatus.Processing
        && availableKeys.has(chapterLangKey(c.chapterNumber, c.language))
      )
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
    const stillAvailableKeys = new Set(
      (await db.select({
        chapterNumber: chapters.chapterNumber,
        language: chapters.language
      })
        .from(chapters)
        .where(and(
          eq(chapters.mangaId, message.mangaId),
          eq(chapters.status, ChapterStatus.Available)
        ))
        .all())
        .map(c => chapterLangKey(c.chapterNumber, c.language))
    )

    const toDownload = pendingDownloads.filter((ch) => {
      if (!ch.sourceChapterId) return false
      return !stillAvailableKeys.has(chapterLangKey(ch.chapterNumber, ch.language))
    })

    // Coalesce: skip chapters that already have a fresh download-pages job.
    const dispatchedFailures: Array<{ chapterId: string, error: string }> = []
    await Promise.all(toDownload
      .map(async (ch) => {
        const existingJobs = await findProcessingJobsForChapter(env.DB, ch.id)
        if (existingJobs.some(job => !isJobClaimStale(job.claimedAt))) {
          logger.info('Skipping download dispatch; chapter already has active job', {
            chapterId: ch.id,
            mangaId: message.mangaId
          })
          return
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
