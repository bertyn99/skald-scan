import { chapters, ChapterStatus, pages } from '@skald-scan/shared'
import { and, eq, ne } from 'drizzle-orm'

import { fetchSourcePageImage } from '../utils/cover'
import { type D1Binding, useDrizzle } from '../utils/drizzle'
import { formatJobError } from '../utils/format-job-error'
import { QueueRetryAfterError } from '../utils/queue-errors'
import { getSources } from '../utils/sources'
import {
  assertSourceRequestAllowed,
  createSourceRateLimitStore,
  handleSourceRateLimitResponse
} from '../utils/source-rate-limit'
import { storePageVariants } from '../utils/image-transform'
import {
  getMediaCdnPublicOrigin,
  purgeChapterPageMediaEdgeCache
} from '../utils/media-cdn-edge-cache'
import { logger } from '../utils/logger'
import { decideChapterSlot } from '../utils/chapter-slot'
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
  type StorageBucketBinding
} from '../utils/storage'

export type DownloadPagesEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  CACHE?: CacheKvBinding
  BETTER_AUTH_URL?: string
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

  try {
    await assertSourceRequestAllowed(message.sourceId, rateLimitStore)

    const chapterRow = await db.select({
      chapterNumber: chapters.chapterNumber,
      language: chapters.language
    })
      .from(chapters)
      .where(eq(chapters.id, message.chapterId))
      .get()

    if (!chapterRow) {
      const missing = new Error(`Chapter ${message.chapterId} not found`)
      await failQueueJob(env.DB, message.jobId, missing)
      throw missing
    }

    // Another worker already owns a fresh download for this chapter — skip.
    // Bail out of cloned secondary-source downloads when another source already
    // has this chapter Available (e.g. leftover jobs from pre-dedupe syncs).
    const concurrentJobs = await findProcessingJobsForChapter(env.DB, message.chapterId)
    const sibling = await db.select({ id: chapters.id })
      .from(chapters)
      .where(and(
        eq(chapters.mangaId, message.mangaId),
        eq(chapters.chapterNumber, chapterRow.chapterNumber),
        eq(chapters.language, chapterRow.language ?? 'en'),
        eq(chapters.status, ChapterStatus.Available),
        ne(chapters.id, message.chapterId)
      ))
      .get()

    const decision = decideChapterSlot({
      intent: 'fill',
      actingChapterId: message.chapterId,
      actingJobId: message.jobId,
      occupants: sibling
        ? [{
            id: sibling.id,
            status: ChapterStatus.Available,
            sourceId: null,
            pagesCount: null
          }]
        : [],
      jobs: concurrentJobs
    })

    switch (decision.action) {
      case 'skipConcurrent': {
        await completeQueueJob(env.DB, message.jobId, { skippedConcurrent: true })
        logger.info('Skipped download; concurrent job already processing chapter', {
          chapterId: message.chapterId,
          mangaId: message.mangaId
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
        await completeQueueJob(env.DB, message.jobId, {
          skippedDuplicate: true,
          availableChapterId: decision.availableChapterId
        })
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

    const pagesData = await getSources().pages(message.sourceId, message.sourceChapterId)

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

      await assertSourceRequestAllowed(message.sourceId, rateLimitStore)

      const { buffer: imageBuffer, contentType } = await fetchSourcePageImage(page.url, {
        beforeAssert: async (status, headers) => {
          await handleSourceRateLimitResponse(
            message.sourceId,
            rateLimitStore,
            status,
            headers.get('retry-after')
          )
        }
      })

      await storePageVariants(env, r2Key, imageBuffer, contentType)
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
        fileSize: imageBuffer.byteLength,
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
        status: ChapterStatus.Available
      })
      .where(eq(chapters.id, message.chapterId))

    await completeQueueJob(env.DB, message.jobId, { pagesCount: pageValues.length })
  } catch (error) {
    if (error instanceof QueueRetryAfterError) {
      // Release the job lock so claimQueueJob can re-claim on redelivery.
      // Without this, the row stays 'processing' and the retry silently no-ops.
      if (!pagesInserted && uploadedBaseKeys.length > 0) {
        await purgeR2BaseKeys(env, uploadedBaseKeys)
      }
      await failQueueJob(env.DB, message.jobId, error, {
        retryAfterSeconds: error.delaySeconds,
        retryReason: 'rate-limited'
      })
      throw error
    }

    await db.update(chapters)
      .set({ status: ChapterStatus.Unavailable })
      .where(eq(chapters.id, message.chapterId))

    if (!pagesInserted && uploadedBaseKeys.length > 0) {
      await purgeR2BaseKeys(env, uploadedBaseKeys)
    }
    await purgeChapterPartialPages(env, [message.chapterId])

    await failQueueJob(env.DB, message.jobId, error)
    logger.error('Page download job failed', {
      jobId: message.jobId,
      chapterId: message.chapterId,
      sourceId: message.sourceId,
      sourceChapterId: message.sourceChapterId,
      error: formatJobError(error)
    })
    throw error
  }
}
