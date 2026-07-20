import {
  DEFAULT_LANGUAGES,
  chapters,
  mangaSources,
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
  purgeChapterStorage,
  type SyncChaptersQueueMessage
} from '../utils/storage'
import { useDrizzle } from '../utils/drizzle'

export async function handleSyncChapters(
  message: SyncChaptersQueueMessage,
  env: SyncQueueRuntimeEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId))) {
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

    // sourceRow.languages is JSON text — parse with fallback to DEFAULT_LANGUAGES.
    const configuredLanguages = parseLanguageList(
      sourceRow?.languages ? safeJsonParse(sourceRow.languages) : DEFAULT_LANGUAGES
    )

    const { data: allChapters, total } = await source.getMangaChapters(
      message.sourceMangaId,
      {
        language: configuredLanguages,
        includeUnavailable: true
      }
    )

    const existingChapters = await db.select({
      id: chapters.id,
      sourceChapterId: chapters.sourceChapterId
    })
      .from(chapters)
      .where(and(
        eq(chapters.mangaId, message.mangaId),
        eq(chapters.sourceId, message.sourceId)
      ))
      .all()

    const existingIds = new Set(
      existingChapters
        .filter(c => c.sourceChapterId !== null)
        .map(c => c.sourceChapterId as string)
    )
    const newSourceChapters = allChapters.filter(ch => !existingIds.has(ch.id))

    // Build chapter records, filtering out invalid chapter numbers.
    const chapterRecords = newSourceChapters
      .filter(ch => Number.isFinite(ch.chapterNumber))
      .map((ch, index) => ({
        id: crypto.randomUUID(),
        mangaId: message.mangaId,
        title: ch.title ?? `Chapter ${ch.chapterNumber}`,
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

    // Enqueue page downloads for every chapter still awaiting pages.
    // Scrapers (MangaHere, MangaKakalot, etc.) report pagesCount=0 on list pages;
    // only MangaDex-like APIs provide counts up front.
    const pendingDownloads = await db.select({
      id: chapters.id,
      sourceChapterId: chapters.sourceChapterId
    })
      .from(chapters)
      .where(and(
        eq(chapters.mangaId, message.mangaId),
        eq(chapters.sourceId, message.sourceId),
        inArray(chapters.status, [ChapterStatus.Processing, ChapterStatus.Unavailable]),
        eq(chapters.pagesCount, 0)
      ))
      .all()

    await Promise.all(pendingDownloads
      .filter(ch => ch.sourceChapterId)
      .map(ch =>
        dispatchSyncQueueMessage(env, {
          type: 'download-pages',
          jobId: crypto.randomUUID(),
          mangaId: message.mangaId,
          chapterId: ch.id,
          sourceId: message.sourceId,
          sourceChapterId: ch.sourceChapterId!
        }).catch((error) => {
          logger.warn('Page download dispatch failed for chapter', {
            chapterId: ch.id,
            sourceChapterId: ch.sourceChapterId,
            error: String(error)
          })
        })
      ))

    // Soft-delete chapters that no longer exist remotely across ANY language.
    const sourceChapterIds = new Set(allChapters.map(ch => ch.id))
    const removedChapterIds = existingChapters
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

    await completeQueueJob(env.DB, message.jobId, { newChapters: chapterRecords.length })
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
