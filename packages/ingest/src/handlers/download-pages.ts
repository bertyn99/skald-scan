import { chapters, ChapterStatus, encodeJobFinish, jobFinishLogFields, pages } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError } from 'evlog'

import {
  findAvailableSibling,
  releaseChapterToPending,
  scheduleChapterDownloadRetry
} from '../queries/chapters.ts'
import { ingestListedPages } from '../utils/ingest-listed-pages.ts'
import { fetchSourcePageImage } from '../utils/cover.ts'
import { useDrizzle } from '../utils/drizzle.ts'
import { QueueRetryAfterError, RATE_LIMITED_RETRY_REASON } from '../utils/queue-errors.ts'
import { getSources } from '../utils/sources.ts'
import {
  assertSourceRequestAllowed,
  createSourceRateLimitStore,
  handleSourceRateLimitResponse
} from '../utils/source-rate-limit.ts'
import {
  getMediaCdnPublicOrigin,
  purgeChapterPageMediaEdgeCache
} from '../utils/media-cdn-edge-cache.ts'
import { captureIngestError, type RequestLogger } from '../utils/logger.ts'
import { decideChapterSlot, isStaleDownloadSource } from '../utils/chapter-slot.ts'
import { admitDownloadWave } from '../utils/download-wave.ts'
import {
  isDownloadRetryExhausted,
  nextDownloadAttemptAt,
  SLOT_FAILOVER_AFTER_ATTEMPTS
} from '../utils/download-retry.ts'
import { trySlotFailover } from '../utils/slot-failover.ts'
import {
  cancelQueueJob,
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
  findProcessingJobsForChapter,
  isJobClaimStale,
  purgeChapterPartialPages,
  purgeR2BaseKeys,
  type DownloadPagesQueueMessage,
  type IngestEnv
} from '../utils/storage.ts'

export type DownloadPagesEnv = IngestEnv

export async function handleDownloadPages(
  message: DownloadPagesQueueMessage,
  env: IngestEnv,
  log: RequestLogger
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, {
    type: 'download-pages',
    mangaId: message.mangaId,
    chapterId: message.chapterId
  }))) {
    log.set({ skip: { reason: 'already-claimed' } })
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
      const missing = createError({
        message: `Chapter ${message.chapterId} not found`,
        status: 404,
        code: 'NOT_FOUND',
        why: 'The chapter row is missing from D1'
      })
      log.error(missing)
      log.set({ status: 404 })
      await failQueueJob(env.DB, message.jobId, missing)
      return
    }

    if (isStaleDownloadSource(
      { sourceId: chapterRow.sourceId, sourceChapterId: chapterRow.sourceChapterId },
      { sourceId: message.sourceId, sourceChapterId: message.sourceChapterId }
    )) {
      const finish = {
        type: 'pages' as const,
        outcome: 'skipped' as const,
        reason: 'stale-source' as const,
        messageSourceId: message.sourceId,
        chapterSourceId: chapterRow.sourceId
      }
      await completeQueueJob(env.DB, message.jobId, encodeJobFinish(finish))
      log.set(jobFinishLogFields(finish))
      return
    }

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
        const finish = {
          type: 'pages' as const,
          outcome: 'skipped' as const,
          reason: 'concurrent' as const
        }
        await completeQueueJob(env.DB, message.jobId, encodeJobFinish(finish))
        const remaining = await findProcessingJobsForChapter(env.DB, message.chapterId)
        const otherFresh = remaining.some(
          job => job.jobId !== message.jobId && !isJobClaimStale(job.claimedAt)
        )
        if (!otherFresh) {
          await releaseChapterToPending(db, message.chapterId)
        }
        log.set({
          ...jobFinishLogFields(finish),
          skip: {
            reason: 'concurrent',
            releasedToPending: !otherFresh
          }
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
        const finish = {
          type: 'pages' as const,
          outcome: 'skipped' as const,
          reason: 'duplicate' as const,
          availableChapterId: decision.availableChapterId
        }
        await completeQueueJob(env.DB, message.jobId, encodeJobFinish(finish))
        log.set({
          ...jobFinishLogFields(finish),
          skip: {
            reason: 'duplicate',
            availableChapterId: decision.availableChapterId,
            chapterNumber: chapterRow.chapterNumber
          }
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

    await assertSourceRequestAllowed(message.sourceId, rateLimitStore)

    await db.update(chapters)
      .set({ status: ChapterStatus.Processing })
      .where(eq(chapters.id, message.chapterId))

    await purgeChapterPartialPages(env, [message.chapterId])

    let pagesData
    try {
      pagesData = await getSources().pages(message.sourceId, message.sourceChapterId)
    } catch (pagesError) {
      const errObj = pagesError as { code?: string, statusCode?: number, retryAfterMs?: number } | null
      if (errObj?.code === 'RATE_LIMITED' || errObj?.statusCode === 429) {
        const retryAfterHeader = typeof errObj.retryAfterMs === 'number' && errObj.retryAfterMs > 0
          ? String(Math.ceil(errObj.retryAfterMs / 1000))
          : null
        await handleSourceRateLimitResponse(
          message.sourceId,
          rateLimitStore,
          429,
          retryAfterHeader
        )
      }
      throw pagesError
    }
    pagesListed = pagesData.length
    if (pagesListed === 0) {
      throw createError({
        message: 'Source listed 0 pages',
        status: 422,
        code: 'EMPTY_LISTING',
        why: 'The Source returned no page images for this Chapter'
      })
    }

    const pageValues = await ingestListedPages({
      env,
      mangaId: message.mangaId,
      chapterId: message.chapterId,
      sourceId: message.sourceId,
      pages: pagesData,
      fetchPage: async (url) => fetchSourcePageImage(url, {
        sourceId: message.sourceId,
        beforeAssert: async (status, headers) => {
          await handleSourceRateLimitResponse(
            message.sourceId,
            rateLimitStore,
            status,
            headers.get('retry-after')
          )
        }
      }),
      onStored: async (pageNumber, r2Key) => {
        uploadedBaseKeys.push(r2Key)
        await purgeChapterPageMediaEdgeCache(
          getMediaCdnPublicOrigin(env),
          message.mangaId,
          message.chapterId,
          pageNumber
        )
      }
    })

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
      .where(and(
        eq(chapters.id, message.chapterId),
        eq(chapters.sourceId, message.sourceId),
        eq(chapters.sourceChapterId, message.sourceChapterId)
      ))

    pagesStored = pageValues.length
    const finish = {
      type: 'pages' as const,
      outcome: 'stored' as const,
      listed: pagesListed ?? 0,
      stored: pagesStored
    }
    await completeQueueJob(env.DB, message.jobId, encodeJobFinish(finish))
    log.set(jobFinishLogFields(finish))
  } catch (error) {
    if (error instanceof QueueRetryAfterError) {
      // Release the job lock so claimQueueJob can re-claim on redelivery.
      // Without this, the row stays 'processing' and the retry silently no-ops.
      // Do not admit a new wave: reclaim would clone this Chapter onto a new Job.
      admitWave = false
      if (!pagesInserted && uploadedBaseKeys.length > 0) {
        await purgeR2BaseKeys(env, uploadedBaseKeys)
      }
      captureIngestError(log, error, { next: `queue-retry-after ${error.delaySeconds}s` })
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

    await failQueueJob(env.DB, message.jobId, error, {
      sourceId: message.sourceId,
      ...(pagesListed != null
        ? encodeJobFinish({
            type: 'pages',
            outcome: 'stored',
            listed: pagesListed,
            stored: pagesStored
          })
        : {})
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
          captureIngestError(log, error, {
            next: 'slot-failover',
            failover: {
              fromSourceId: failover.fromSourceId,
              toSourceId: failover.toSourceId,
              sourceChapterId: failover.sourceChapterId
            },
            attempt: attemptCount
          })
          return
        }
      } catch (failoverError) {
        log.warn('Slot failover threw; continuing download retry path', {
          failoverError: String(failoverError)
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
        .where(and(
          eq(chapters.id, message.chapterId),
          eq(chapters.sourceId, message.sourceId),
          eq(chapters.sourceChapterId, message.sourceChapterId)
        ))
      captureIngestError(log, error, {
        next: 'unavailable',
        attempt: attemptCount
      })
      return
    }

    await scheduleChapterDownloadRetry(db, message.chapterId, {
      attemptCount,
      nextAttemptAt: nextDownloadAttemptAt(attemptCount)
    })
    captureIngestError(log, error, {
      next: 'retry-scheduled',
      attempt: attemptCount
    })
  } finally {
    if (admitWave) {
      try {
        await admitDownloadWave(env)
      } catch (waveError) {
        log.warn('admitDownloadWave failed in finally; cron will heal', {
          waveError: String(waveError)
        })
      }
    }
  }
}
