import { unzipSync } from 'fflate'
import { chapters, ChapterStatus, encodeJobFinish, jobFinishLogFields, pages } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'

import { findAvailableSibling } from '../queries/chapters.ts'
import { useDrizzle } from '../utils/drizzle.ts'
import { captureIngestError, type RequestLogger } from '../utils/logger.ts'
import { decideChapterSlot } from '../utils/chapter-slot.ts'
import { storeIngestedPage } from '../utils/store-ingested-page.ts'
import {
  getMediaCdnPublicOrigin,
  purgeChapterPageMediaEdgeCache
} from '../utils/media-cdn-edge-cache.ts'
import {
  buildPageR2Key,
  cancelQueueJob,
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
  findProcessingJobsForChapter,
  isJobClaimStale,
  purgeChapterPartialPages,
  purgeR2BaseKeys
} from '../utils/storage.ts'
import type { IngestEnv } from '../utils/storage.ts'

export type ExtractZipEnv = IngestEnv

export type ExtractZipMessage = {
  type: 'extract-zip'
  jobId: string
  mangaId: string
  chapterId: string
  tempR2Key: string
  pageOrder?: string[]
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp'])
const INSERT_CHUNK_SIZE = 9
/** Reject compressed archives before unzipSync (Workers memory). */
export const MAX_COMPRESSED_ZIP_BYTES = 25 * 1024 * 1024
const MAX_UNCOMPRESSED_BYTES = 500_000_000

function detectContentType(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  switch (ext) {
    case 'png': return 'image/png'
    case 'jpg':
    case 'jpeg': return 'image/jpeg'
    case 'webp': return 'image/webp'
    case 'gif': return 'image/gif'
    default: return 'application/octet-stream'
  }
}

function isImageFile(fileName: string): boolean {
  const normalized = fileName.replace(/\\/g, '/')
  if (normalized.startsWith('.') || normalized.includes('/.')) {
    return false
  }
  if (normalized.startsWith('__MACOSX/')) {
    return false
  }
  const ext = normalized.split('.').pop()?.toLowerCase() ?? ''
  return IMAGE_EXTENSIONS.has(ext)
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

function orderEntries(
  entries: Array<[string, Uint8Array]>,
  pageOrder?: string[]
): Array<[string, Uint8Array]> {
  if (!pageOrder || pageOrder.length === 0) {
    return entries.sort(([a], [b]) => naturalCompare(a, b))
  }

  const orderMap = new Map(pageOrder.map((name, index) => [name, index]))
  return entries.sort(([a], [b]) => {
    const ai = orderMap.get(a)
    const bi = orderMap.get(b)
    if (ai !== undefined && bi !== undefined) return ai - bi
    if (ai !== undefined) return -1
    if (bi !== undefined) return 1
    return naturalCompare(a, b)
  })
}

export async function handleExtractZip(
  message: ExtractZipMessage,
  env: IngestEnv,
  log: RequestLogger
): Promise<void> {
  const db = useDrizzle(env.DB)

  if (!(await claimQueueJob(env.DB, message.jobId, {
    type: 'extract-zip',
    mangaId: message.mangaId,
    chapterId: message.chapterId
  }))) {
    log.set({ skip: { reason: 'already-claimed' } })
    return
  }

  // Look up the chapter's sourceId so pages are correctly attributed.
  // Fail closed when the chapter row is missing — never default to MangaDex.
  const chapterRow = await db.select({
    sourceId: chapters.sourceId,
    mangaId: chapters.mangaId,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language
  })
    .from(chapters)
    .where(eq(chapters.id, message.chapterId))
    .get()
  if (!chapterRow?.sourceId) {
    await failQueueJob(env.DB, message.jobId, new Error(
      `Chapter ${message.chapterId} not found; cannot attribute ZIP pages`
    ))
    throw new Error(`Chapter ${message.chapterId} not found; cannot attribute ZIP pages`)
  }
  if (chapterRow.mangaId !== message.mangaId) {
    const mismatch = new Error(
      `Chapter ${message.chapterId} belongs to manga ${chapterRow.mangaId}, not ${message.mangaId}`
    )
    await failQueueJob(env.DB, message.jobId, mismatch)
    throw mismatch
  }
  const chapterSourceId = chapterRow.sourceId

  const uploadedBaseKeys: string[] = []
  let pagesInserted = false
  let pagesListed: number | null = null
  let pagesStored = 0

  try {
    const sibling = await findAvailableSibling(db, {
      mangaId: message.mangaId,
      chapterNumber: chapterRow.chapterNumber,
      language: chapterRow.language,
      excludeChapterId: message.chapterId
    })

    const concurrentJobs = await findProcessingJobsForChapter(env.DB, message.chapterId)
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
        log.set({
          ...jobFinishLogFields(finish),
          skip: { reason: 'concurrent' }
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
        if (env.STORAGE.delete) {
          await env.STORAGE.delete(message.tempR2Key).catch(() => undefined)
        }
        await completeQueueJob(env.DB, message.jobId, encodeJobFinish({
          type: 'pages',
          outcome: 'skipped',
          reason: 'duplicate',
          availableChapterId: decision.availableChapterId
        }))
        log.set({
          skip: {
            reason: 'duplicate',
            availableChapterId: decision.availableChapterId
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

    await db.update(chapters)
      .set({ status: ChapterStatus.Processing })
      .where(eq(chapters.id, message.chapterId))

    await purgeChapterPartialPages(env, [message.chapterId])

    const zipObject = await env.STORAGE.get(message.tempR2Key)
    if (!zipObject) {
      throw new Error(`ZIP not found in R2 at key: ${message.tempR2Key}`)
    }

    const arrayBuffer = zipObject.body
      ? await new Response(zipObject.body).arrayBuffer()
      : new ArrayBuffer(0)
    if (arrayBuffer.byteLength > MAX_COMPRESSED_ZIP_BYTES) {
      throw new Error(
        `ZIP compressed size ${arrayBuffer.byteLength} exceeds ${MAX_COMPRESSED_ZIP_BYTES} bytes`
      )
    }
    const decompressed = unzipSync(new Uint8Array(arrayBuffer))

    let uncompressedBytes = 0
    for (const data of Object.values(decompressed)) {
      uncompressedBytes += data.byteLength
      if (uncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
        throw new Error(
          `ZIP uncompressed size exceeds ${MAX_UNCOMPRESSED_BYTES} bytes`
        )
      }
    }

    const imageEntries = orderEntries(
      Object.entries(decompressed).filter(([fileName]) => isImageFile(fileName)),
      message.pageOrder
    )
    pagesListed = imageEntries.length

    if (imageEntries.length === 0) {
      throw new Error(`No image files found in ZIP: ${message.tempR2Key}`)
    }

    const pageRows: Array<{
      id: string
      chapterId: string
      pageNumber: number
      imageUrl: string
      r2Key: string
      sourceId: string
      fileSize: number
    }> = []

    for (let index = 0; index < imageEntries.length; index++) {
      const entry = imageEntries[index]
      if (!entry) continue
      const [fileName, fileData] = entry
      const pageNumber = index + 1
      const r2Key = buildPageR2Key(message.mangaId, message.chapterId, pageNumber)
      const contentType = detectContentType(fileName)

      const bytes = (
        fileData.byteOffset === 0 && fileData.byteLength === fileData.buffer.byteLength
          ? fileData.buffer
          : fileData.slice().buffer
      ) as ArrayBuffer

      const stored = await storeIngestedPage(env, r2Key, bytes, contentType)
      uploadedBaseKeys.push(r2Key)

      await purgeChapterPageMediaEdgeCache(
        getMediaCdnPublicOrigin(env),
        message.mangaId,
        message.chapterId,
        pageNumber
      )

      pageRows.push({
        id: crypto.randomUUID(),
        chapterId: message.chapterId,
        pageNumber,
        imageUrl: `/api/manga/${message.mangaId}/chapters/${message.chapterId}/pages/${pageNumber}`,
        r2Key,
        sourceId: chapterSourceId,
        fileSize: stored.byteLength
      })
    }

    for (let i = 0; i < pageRows.length; i += INSERT_CHUNK_SIZE) {
      await db.insert(pages).values(pageRows.slice(i, i + INSERT_CHUNK_SIZE)).onConflictDoNothing({ target: [pages.chapterId, pages.pageNumber] })
    }
    pagesInserted = true

    await db.update(chapters)
      .set({
        status: ChapterStatus.Available,
        pagesCount: pageRows.length
      })
      .where(eq(chapters.id, message.chapterId))

    if (env.STORAGE.delete) {
      await env.STORAGE.delete(message.tempR2Key)
    }

    pagesStored = pageRows.length
    const finish = {
      type: 'pages' as const,
      outcome: 'stored' as const,
      listed: pagesListed ?? 0,
      stored: pagesStored
    }
    await completeQueueJob(env.DB, message.jobId, encodeJobFinish(finish))
    log.set(jobFinishLogFields(finish))
  } catch (error) {
    if (!pagesInserted && uploadedBaseKeys.length > 0) {
      await purgeR2BaseKeys(env, uploadedBaseKeys)
    }
    await purgeChapterPartialPages(env, [message.chapterId])
    if (!pagesInserted) {
      await db.update(chapters)
        .set({ status: ChapterStatus.Unavailable })
        .where(eq(chapters.id, message.chapterId))
        .catch(() => undefined)
    }

    await failQueueJob(env.DB, message.jobId, error, pagesListed != null
      ? encodeJobFinish({
          type: 'pages',
          outcome: 'stored',
          listed: pagesListed,
          stored: pagesStored
        })
      : undefined)
    captureIngestError(log, error)
    throw error
  }
}
