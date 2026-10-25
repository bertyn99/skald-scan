import { chapters, ChapterStatus, encodeJobFinish, pages } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'

import {
  findAvailableSibling,
  releaseChapterToPending,
  scheduleChapterDownloadRetry
} from '../queries/chapters'
import { fetchSourcePageImage } from '../utils/cover'
import { type D1Binding, useDrizzle } from '../utils/drizzle'
import { formatJobError } from '../utils/format-job-error'
import { QueueRetryAfterError, RATE_LIMITED_RETRY_REASON } from '../utils/queue-errors'
import { getSources } from '../utils/sources'
import {
  assertSourceRequestAllowed,
  createSourceRateLimitStore,
  handleSourceRateLimitResponse
} from '../utils/source-rate-limit'
import { storeIngestedPage } from '../utils/media-image'
import {
  getMediaCdnPublicOrigin,
  purgeChapterPageMediaEdgeCache
} from '../utils/media-cdn-edge-cache'
import { logger } from '../utils/logger'
import { decideChapterSlot, isStaleDownloadSource } from '../utils/chapter-slot'
import { admitDownloadWave } from '../utils/download-wave'
import {
  isDownloadRetryExhausted,
  nextDownloadAttemptAt,
  SLOT_FAILOVER_AFTER_ATTEMPTS
} from '../utils/download-retry'
import { trySlotFailover } from '../utils/slot-failover'
import {
  buildPageR2Key,
  cancelQueueJob,
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
  findProcessingJobsForChapter,
  isJobClaimStale,
  purgeChapterPartialPages,
  purgeR2BaseKeys,
  type CacheKvBinding,
  type DownloadPagesQueueMessage,
  type QueueBinding,
  type StorageBucketBinding
} from '../utils/storage'

export type DownloadPagesEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  CACHE?: CacheKvBinding
  BETTER_AUTH_URL?: string
  SYNC_QUEUE?: QueueBinding
  SYNC_DOWNLOAD_QUEUE?: QueueBinding
}

export async function handleDownloadPages(
  message: DownloadPagesQueueMessage,
  env: DownloadPagesEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, {
    type: 'download-pages',
    mangaId: message.mangaId,
    chapterId: message.chapterId
  }))) {
    return
  }

  const db = useDrizzle(env.DB)
  const rateLimitStore = createSourceRateLimitStore(env.CACHE)
  const uploadedBaseKeys: string[] = []
  let pagesInserted = false
  let admitWave = true
  let chapterAttemptCount = 0
  let chapterSlot: { chapterNumber: number, language: string | null } | null = null
  let pagesListed: number | null = null
  let pagesStored = 0

  try {
    const chapterRow = await db.select({
      chapterNumber: chapters.chapterNumber,
      language: chapters.language,
      downloadAttemptCount: chapters.downloadAttemptCount,
      sourceId: chapters.sourceId,
      sourceChapterId: chapters.sourceChapterId
    })
      .from(chapters)
      .where(eq(chapters.id, message.chapterId))
      .get()

    if (!chapterRow) {
      const missing = new Error(`Chapter ${message.chapterId} not found`)
      await failQueueJob(env.DB, message.jobId, missing)
      return
    }

    if (isStaleDownloadSource(
      { sourceId: chapterRow.sourceId, sourceChapterId: chapterRow.sourceChapterId },
      { sourceId: message.sourceId, sourceChapterId: message.sourceChapterId }
    )) {
      await completeQueueJob(env.DB, message.jobId, encodeJobFinish({
        type: 'pages',
        outcome: 'skipped',
        reason: 'stale-source',
        messageSourceId: message.sourceId,
        chapterSourceId: chapterRow.sourceId
      }))
      logger.info('Skipped stale download-pages message', {
        jobId: message.jobId,
        chapterId: message.chapterId,
        messageSourceId: message.sourceId,
        chapterSourceId: chapterRow.sourceId
      })
      return
    }

    await assertSourceRequestAllowed(message.sourceId, rateLimitStore)

    chapterAttemptCount = chapterRow.downloadAttemptCount ?? 0
    chapterSlot = {
      chapterNumber: chapterRow.chapterNumber,
      language: chapterRow.language
    }

    // Another worker already owns a fresh download for this chapter — skip.
    // Bail out of cloned secondary-source downloads when another source already
    // has this chapter Available (e.g. leftover jobs from pre-dedupe syncs).
    const concurrentJobs = await findProcessingJobsForChapter(env.DB, message.chapterId)
    const sibling = await findAvailableSibling(db, {
      mangaId: message.mangaId,
      chapterNumber: chapterRow.chapterNumber,
      language: chapterRow.language,
      excludeChapterId: message.chapterId
    })

    const decision = decideChapterSlot({
      intent: 'fill',
      actingChapterId: message.chapterId,
      actingJobId: message.jobId,
      occupants: sibling
        ? [{
            id: sibling.id,
            status: ChapterStatus.Available,
            sourceId: null,
            pagesCount: sibling.pagesCount
          }]
        : [],
      jobs: concurrentJobs
    })

    switch (decision.action) {
      case 'skipConcurrent': {
        await completeQueueJob(env.DB, message.jobId, encodeJobFinish({
          type: 'pages',
          outcome: 'skipped',
          reason: 'concurrent'
        }))
        const remaining = await findProcessingJobsForChapter(env.DB, message.chapterId)
        const otherFresh = remaining.some(
          job => job.jobId !== message.jobId && !isJobClaimStale(job.claimedAt)
        )
        if (!otherFresh) {
          await releaseChapterToPending(db, message.chapterId)
        }
        logger.info('Skipped download; concurrent job already processing chapter', {
          chapterId: message.chapterId,
          mangaId: message.mangaId,
          releasedToPending: !otherFresh
        })
        return
      }
      case 'supersedeSibling': {
        await db.update(chapters)
          .set({ status: ChapterStatus.Unavailable })
          .where(eq(chapters.id, message.chapterId))

        for (const job of concurrentJobs) {
          if (job.jobId === message.jobId) continue
          if (!isJobClaimStale(job.claimedAt)) {
            await cancelQueueJob(env.DB, job.jobId, 'Duplicate chapter superseded by available sibling')
          }
        }

        await purgeChapterPartialPages(env, [message.chapterId])
        await completeQueueJob(env.DB, message.jobId, encodeJobFinish({
          type: 'pages',
          outcome: 'skipped',
          reason: 'duplicate',
          availableChapterId: decision.availableChapterId
        }))
        logger.info('Skipped download for duplicate chapter', {
          chapterId: message.chapterId,
          availableChapterId: decision.availableChapterId,
          chapterNumber: chapterRow.chapterNumber
        })
        return
      }
      case 'proceed':
      case 'defer':
        break
      default: {
        const _exhaustive: never = decision
        throw new Error(`Unhandled chapter-slot decision: ${String(_exhaustive)}`)
      }
    }

    await db.update(chapters)
      .set({ status: ChapterStatus.Processing })
      .where(eq(chapters.id, message.chapterId))

    await purgeChapterPartialPages(env, [message.chapterId])

    const pagesData = await getSources().pages(message.sourceId, message.sourceChapterId)
    pagesListed = pagesData.length
    if (pagesListed === 0) {
      throw new Error('Source listed 0 pages')
    }

    const pageValues: Array<{
      id: string
      chapterId: string
      pageNumber: number
      imageUrl: string
      r2Key: string
      fileSize: number
      sourceId: string
    }> = []

    for (const [index, page] of pagesData.entries()) {
      const pageNumber = index + 1
      const r2Key = buildPageR2Key(message.mangaId, message.chapterId, pageNumber)

      const { buffer: imageBuffer, contentType } = await fetchSourcePageImage(page.url, {
        sourceId: message.sourceId,
        beforeAssert: async (status, headers) => {
          await handleSourceRateLimitResponse(
            message.sourceId,
            rateLimitStore,
            status,
            headers.get('retry-after')
          )
        }
      })

      const stored = await storeIngestedPage(env, r2Key, imageBuffer, contentType)
      uploadedBaseKeys.push(r2Key)

      await purgeChapterPageMediaEdgeCache(
        getMediaCdnPublicOrigin(env),
        message.mangaId,
        message.chapterId,
        pageNumber
      )

      pageValues.push({
        id: crypto.randomUUID(),
        chapterId: message.chapterId,
        pageNumber,
        imageUrl: page.url,
        r2Key,
        fileSize: stored.byteLength,
        sourceId: message.sourceId
      })
    }

    // D1 hard limit is 100 bound parameters per statement. pages has 10 columns
    // → 9 rows × 10 cols = 90 params (headroom for future column additions).
    const CHUNK_SIZE = 9
    for (let i = 0; i < pageValues.length; i += CHUNK_SIZE) {
      const chunk = pageValues.slice(i, i + CHUNK_SIZE)
      await db.insert(pages).values(chunk).onConflictDoNothing({ target: [pages.chapterId, pages.pageNumber] })
    }
    pagesInserted = true

    await db.update(chapters)
      .set({
        pagesCount: pageValues.length,
        status: ChapterStatus.Available,
        downloadAttemptCount: 0,
        nextAttemptAt: null
      })
      .where(eq(chapters.id, message.chapterId))

    pagesStored = pageValues.length
    await completeQueueJob(env.DB, message.jobId, encodeJobFinish({
      type: 'pages',
      outcome: 'stored',
      listed: pagesListed ?? 0,
      stored: pagesStored
    }))
  } catch (error) {
    if (error instanceof QueueRetryAfterError) {
      // Release the job lock so claimQueueJob can re-claim on redelivery.
      // Without this, the row stays 'processing' and the retry silently no-ops.
      // Do not admit a new wave: reclaim would clone this Chapter onto a new Job.
      admitWave = false
      if (!pagesInserted && uploadedBaseKeys.length > 0) {
        await purgeR2BaseKeys(env, uploadedBaseKeys)
      }
      await failQueueJob(env.DB, message.jobId, error, {
        ...(pagesListed != null
          ? encodeJobFinish({
              type: 'pages',
              outcome: 'stored',
              listed: pagesListed,
              stored: pagesStored
            })
          : {}),
        retryAfterSeconds: error.delaySeconds,
        retryReason: RATE_LIMITED_RETRY_REASON
      })
      throw error
    }

    if (!pagesInserted && uploadedBaseKeys.length > 0) {
      await purgeR2BaseKeys(env, uploadedBaseKeys)
    }
    await purgeChapterPartialPages(env, [message.chapterId])

    await failQueueJob(env.DB, message.jobId, error, pagesListed != null
      ? encodeJobFinish({
          type: 'pages',
          outcome: 'stored',
          listed: pagesListed,
          stored: pagesStored
        })
      : undefined)
    logger.error('Page download job failed', {
      jobId: message.jobId,
      chapterId: message.chapterId,
      sourceId: message.sourceId,
      sourceChapterId: message.sourceChapterId,
      error: formatJobError(error)
    })

    const attemptCount = chapterAttemptCount + 1
    if (attemptCount >= SLOT_FAILOVER_AFTER_ATTEMPTS && chapterSlot) {
      try {
        const failover = await trySlotFailover(
          { DB: env.DB },
          {
            mangaId: message.mangaId,
            chapterId: message.chapterId,
            chapterNumber: chapterSlot.chapterNumber,
            language: chapterSlot.language,
            currentSourceId: message.sourceId
          }
        )
        if (failover.switched) {
          return
        }
      } catch (failoverError) {
        logger.warn('Slot failover threw; continuing download retry path', {
          jobId: message.jobId,
          chapterId: message.chapterId,
          error: String(failoverError)
        })
      }
    }

    if (isDownloadRetryExhausted(attemptCount)) {
      await db.update(chapters)
        .set({
          status: ChapterStatus.Unavailable,
          downloadAttemptCount: attemptCount,
          nextAttemptAt: null
        })
        .where(eq(chapters.id, message.chapterId))
      logger.error('Page download retries exhausted', {
        chapterId: message.chapterId,
        attemptCount
      })
      return
    }

    await scheduleChapterDownloadRetry(db, message.chapterId, {
      attemptCount,
      nextAttemptAt: nextDownloadAttemptAt(attemptCount)
    })
  } finally {
    if (admitWave) {
      await admitDownloadWave(env)
    }
  }
}
