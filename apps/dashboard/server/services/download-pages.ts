import { chapters, ChapterStatus, pages } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'

import { coverFetchHeaders } from '../utils/cover'
import { type D1Binding, useDrizzle } from '../utils/drizzle'
import { formatJobError } from '../utils/format-job-error'
import { QueueRetryAfterError } from '../utils/queue-errors'
import { getSource } from '../utils/sources'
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
import {
  buildPageR2Key,
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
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

  try {
    await assertSourceRequestAllowed(message.sourceId, rateLimitStore)

    await db.update(chapters)
      .set({ status: ChapterStatus.Processing })
      .where(eq(chapters.id, message.chapterId))

    const source = getSource(message.sourceId)
    const pagesData = await source.getChapterPages(message.sourceChapterId)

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

      const imageResponse = await fetch(page.url, { headers: coverFetchHeaders(page.url) })
      await handleSourceRateLimitResponse(
        message.sourceId,
        rateLimitStore,
        imageResponse.status,
        imageResponse.headers.get('retry-after')
      )
      if (!imageResponse.ok) {
        throw new Error(`Failed to fetch page ${pageNumber}: ${imageResponse.status}`)
      }

      const imageBuffer = await imageResponse.arrayBuffer()
      const contentType = imageResponse.headers.get('content-type') ?? 'image/webp'

      await storePageVariants(env, r2Key, imageBuffer, contentType)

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
      await failQueueJob(env.DB, message.jobId, error, {
        retryAfterSeconds: error.delaySeconds,
        retryReason: 'rate-limited'
      })
      throw error
    }

    await db.update(chapters)
      .set({ status: ChapterStatus.Unavailable })
      .where(eq(chapters.id, message.chapterId))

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
