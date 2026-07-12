import { ChapterStatus, chapters, manga, mangaSources, pages, processedJobs } from '@skald-scan/shared'
import { formatJobError } from './format-job-error'
import { buildJobClaimMetadata } from './parse-job-metadata'
import {
  buildCoverR2Key,
  buildPageR2Key,
  buildTempZipR2Key,
} from '@skald-scan/shared'
import { and, asc, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { createError, getQuery, getRouterParam, readBody, type H3Event } from 'h3'

import { type D1Binding, useDrizzle } from './drizzle'

export { getD1Binding as getDatabaseFromEvent, useDrizzle } from './drizzle'
export type { D1Binding } from './drizzle'

export type ExtractZipQueueMessage = {
  type: 'extract-zip'
  jobId: string
  mangaId: string
  chapterId: string
  tempR2Key: string
}

export type ImportMangaQueueMessage = {
  type: 'import-manga'
  jobId: string
  sourceId: string
  sourceMangaId: string
  libraryMangaId?: string
  languages?: string[]
}

export type SyncChaptersQueueMessage = {
  type: 'sync-chapters'
  jobId: string
  mangaId: string
  sourceId: string
  sourceMangaId: string
}

export type DownloadPagesQueueMessage = {
  type: 'download-pages'
  jobId: string
  mangaId: string
  chapterId: string
  sourceId: string
  sourceChapterId: string
}

export type ResolveFallbackQueueMessage = {
  type: 'resolve-fallback'
  jobId: string
  mangaId: string
  // Chapter IDs that need fallback discovery. Missing/empty = whole manga.
  chapterIds?: string[]
}

export type SyncQueueMessage
  = | ExtractZipQueueMessage
    | ImportMangaQueueMessage
    | SyncChaptersQueueMessage
    | DownloadPagesQueueMessage
    | ResolveFallbackQueueMessage

type QueueBinding = {
  send: (message: SyncQueueMessage) => Promise<void>
}

export type { QueueBinding }

export type StorageObject = {
  body?: ReadableStream<Uint8Array>
  httpEtag?: string
  httpMetadata?: {
    contentType?: string
    cacheControl?: string
  }
}

export type StorageBucketBinding = {
  put: (
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob,
    options?: {
      httpMetadata?: {
        contentType?: string
        cacheControl?: string
      }
      customMetadata?: Record<string, string>
    }
  ) => Promise<unknown>
  get: (key: string) => Promise<StorageObject | null>
  delete?: (key: string) => Promise<void>
  createPresignedUrl?: (key: string, options?: PresignedUrlOptions) => Promise<string | URL>
}

export type CacheKvBinding = {
  get: (
    key: string,
    typeOrOptions?: 'text' | { type?: 'text' | 'json' | 'arrayBuffer' | 'stream' }
  ) => Promise<string | ArrayBuffer | ReadableStream | unknown | null>
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number }
  ) => Promise<void>
  delete: (key: string) => Promise<void>
}

export type DashboardStorageEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  SYNC_QUEUE: QueueBinding
  SYNC_DOWNLOAD_QUEUE?: QueueBinding
  CACHE?: CacheKvBinding
}

export type DashboardStorageCloudflareEnv = Partial<DashboardStorageEnv>

type CloudflareEventContext = {
  cloudflare?: {
    env?: DashboardStorageCloudflareEnv
  }
}

type PresignedUrlOptions = {
  method?: 'PUT' | 'GET' | 'HEAD' | 'DELETE'
  expiresIn?: number
}

type R2BucketWithPresigned = StorageBucketBinding & {
  createPresignedUrl?: (key: string, options?: PresignedUrlOptions) => Promise<string | URL>
}

export { buildCoverR2Key, buildPageR2Key, buildTempZipR2Key } from '@skald-scan/shared'

export const resolvePageR2KeyFromFileName = (
  mangaId: string,
  chapterId: string,
  fileName: string
): string => {
  const pageNumber = getPageNumberFromFileName(fileName)

  if (!Number.isFinite(pageNumber) || pageNumber < 1) {
    throw new Error('fileName must include a positive page number')
  }

  return buildPageR2Key(mangaId, chapterId, pageNumber)
}

export const isZipLikeFileName = (fileName: string): boolean => {
  const normalized = fileName.trim().toLowerCase()

  return normalized.endsWith('.zip') || normalized.endsWith('.cbz')
}

export const getPageNumberFromFileName = (fileName: string): number => {
  const normalized = fileName.trim().toLowerCase()
  const withoutExtension = normalized.replace(/\.[a-z0-9]+$/i, '')
  const numericPart = withoutExtension.match(/\d+/)

  return numericPart ? Number.parseInt(numericPart[0], 10) : Number.NaN
}

export const generateR2UploadPresignedUrl = async (
  bucket: StorageBucketBinding,
  key: string,
  expiresIn = 3600
): Promise<string> => {
  const maybeBucket = bucket as R2BucketWithPresigned

  if (!maybeBucket.createPresignedUrl) {
    throw new Error('R2 createPresignedUrl is not available in this runtime')
  }

  const presignedUrl = await maybeBucket.createPresignedUrl(key, {
    method: 'PUT',
    expiresIn
  })

  return typeof presignedUrl === 'string' ? presignedUrl : presignedUrl.toString()
}

export const getCloudflareStorageEnv = (event: H3Event): DashboardStorageCloudflareEnv => {
  const maybeContext = event.context as H3Event['context'] & CloudflareEventContext
  const env = maybeContext.cloudflare?.env

  if (!env) {
    throw new Error('Cloudflare env bindings are required')
  }

  return env
}

export const getStorageFromEvent = (event: H3Event): StorageBucketBinding => {
  const env = getCloudflareStorageEnv(event)

  if (!env.STORAGE) {
    throw new Error('Cloudflare STORAGE binding is required')
  }

  return env.STORAGE
}

export const getSyncQueueFromEvent = (event: H3Event): QueueBinding => {
  const env = getCloudflareStorageEnv(event)

  if (!env.SYNC_QUEUE) {
    throw new Error('Cloudflare SYNC_QUEUE binding is required')
  }

  return env.SYNC_QUEUE
}

export const getSyncDownloadQueueFromEvent = (event: H3Event): QueueBinding => {
  const env = getCloudflareStorageEnv(event)

  if (!env.SYNC_DOWNLOAD_QUEUE) {
    throw new Error('Cloudflare SYNC_DOWNLOAD_QUEUE binding is required')
  }

  return env.SYNC_DOWNLOAD_QUEUE
}

export const getCacheFromEvent = (event: H3Event): CacheKvBinding => {
  const env = getCloudflareStorageEnv(event)

  if (!env.CACHE) {
    throw new Error('Cloudflare CACHE binding is required')
  }

  return env.CACHE
}

export const requireAuthenticatedSession = (event: H3Event): void => {
  if (!event.context.authSession?.session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }
}

export const requireAdminRole = (event: H3Event): void => {
  requireAuthenticatedSession(event)
  const role = event.context.authSession?.user?.role
  if (role !== 'admin') {
    throw createError({ statusCode: 403, statusMessage: 'Admin access required' })
  }
}

export const readEventBody = async <T>(event: H3Event): Promise<T> => {
  const maybeBody = (event.context as H3Event['context'] & { body?: T }).body

  if (maybeBody !== undefined) {
    return maybeBody
  }

  return await readBody<T>(event)
}

export const readEventQuery = (event: H3Event): Record<string, unknown> => {
  const maybeQuery = (event.context as H3Event['context'] & { query?: Record<string, unknown> }).query

  return maybeQuery ?? getQuery(event)
}

export const readEventParam = (event: H3Event, name: string): string | undefined => {
  const maybeParams = (event.context as H3Event['context'] & { params?: Record<string, string | undefined> }).params

  return maybeParams?.[name] ?? getRouterParam(event, name) ?? undefined
}

// Reclaim stuck processing rows after this threshold (15 min).
// Workers evicted mid-handler (CPU limit, OOM, deploy) leave rows stuck at 'processing'.
const STUCK_CUTOFF_MS = 15 * 60 * 1000

/**
 * Returns the canonical source row for a manga, with syncPriority-aware fallback.
 *
 * 1. Try the row with the lowest non-null syncPriority.
 * 2. If none, fall back to the most recently synced source row.
 * 3. Returns null when no source row exists for this manga at all.
 *
 * Prevents mangas from becoming unmanageable when their primary source row
 * is deleted. Routes that previously filtered WHERE isPrimary = true should
 * use this helper instead.
 */
export const getPrimarySourceRow = async (
  db: ReturnType<typeof useDrizzle>,
  mangaId: string
): Promise<typeof mangaSources.$inferSelect | null> => {
  // Try the highest-priority source (lowest syncPriority value).
  const primary = await db.select()
    .from(mangaSources)
    .where(and(
      eq(mangaSources.mangaId, mangaId),
      isNotNull(mangaSources.syncPriority)
    ))
    .orderBy(asc(mangaSources.syncPriority))
    .limit(1)
    .get()

  if (primary) return primary

  // Fall back to the most recently synced source row for this manga.
  const fallback = await db.select()
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(desc(mangaSources.lastSyncedAt))
    .limit(1)
    .get()

  return fallback ?? null
}

/**
 * Atomic queue-job claim. Returns true when this caller is allowed to process
 * the job, false otherwise. Handles four cases in one statement:
 *
 *   1. Job has never been seen  → INSERT succeeds, claim granted.
 *   2. Job previously failed     → UPDATE back to 'processing', claim granted
 *      (so queue retries actually re-run the work instead of no-opping).
 *   3. Job is 'processing' but claimed > STUCK_CUTOFF_MS (15 min) ago
 *      → UPDATE back to 'processing', claim granted (reclaims rows from
 *      Workers that were evicted mid-handler).
 *   4. Job is 'processing' (recent) or 'completed' → claim denied
 *      (protects against concurrent redeliveries and double-processing).
 *
 * Used by import-manga.ts, sync-chapters.ts, download-pages.ts, extract-zip.ts.
 */
export type JobClaimContext = {
  type: SyncQueueMessage['type']
  mangaId?: string
  chapterId?: string
}

export const claimQueueJob = async (
  database: D1Binding,
  jobId: string,
  context?: JobClaimContext
): Promise<boolean> => {
  // processed_jobs schema requires processed_at + claimed_at + status (NOT NULL).
  // Bind all three params; the UPSERT's WHERE clause gates reclaim to failed
  // rows and stuck processing rows (STUCK_CUTOFF_MS).
  const now = Date.now()
  const cutoff = now - STUCK_CUTOFF_MS
  const claimMetadata = context ? buildJobClaimMetadata(context) : null
  const result = await database
    .prepare(
      `INSERT INTO processed_jobs (job_id, processed_at, claimed_at, status, metadata)
       VALUES (?1, ?2, ?2, 'processing', ?4)
       ON CONFLICT (job_id) DO UPDATE
         SET processed_at = ?2,
             claimed_at = ?2,
             status = 'processing',
             metadata = ?4
         WHERE processed_jobs.status = 'failed'
            OR (processed_jobs.status = 'processing' AND processed_jobs.claimed_at < ?3)
       RETURNING job_id`
    )
    .bind(jobId, now, cutoff, claimMetadata)
    .first<{ job_id: string }>()

  return result?.job_id === jobId
}

/**
 * Marks a queue job as completed with optional metadata.
 *
 * Used by import-manga.ts, sync-chapters.ts, download-pages.ts (migrate when safe).
 */
async function readJobMetadata(
  database: D1Binding,
  jobId: string
): Promise<Record<string, unknown>> {
  const db = useDrizzle(database)
  const row = await db.select({ metadata: processedJobs.metadata })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()

  if (!row?.metadata) {
    return {}
  }

  try {
    return JSON.parse(row.metadata) as Record<string, unknown>
  } catch {
    return {}
  }
}

export const completeQueueJob = async (
  database: D1Binding,
  jobId: string,
  metadata?: Record<string, unknown>
): Promise<void> => {
  const db = useDrizzle(database)
  const existing = await readJobMetadata(database, jobId)
  const merged = metadata ? { ...existing, ...metadata } : existing

  await db.update(processedJobs)
    .set({
      status: 'completed',
      metadata: Object.keys(merged).length > 0 ? JSON.stringify(merged) : null
    })
    .where(eq(processedJobs.jobId, jobId))
}

/**
 * Marks a queue job as failed, recording the error in metadata.
 *
 * Used by import-manga.ts, sync-chapters.ts, download-pages.ts (migrate when safe).
 */
export const failQueueJob = async (
  database: D1Binding,
  jobId: string,
  error: unknown,
  extraMetadata?: Record<string, unknown>
): Promise<void> => {
  const db = useDrizzle(database)
  const existing = await readJobMetadata(database, jobId)
  await db.update(processedJobs)
    .set({
      status: 'failed',
      metadata: JSON.stringify({
        ...existing,
        error: formatJobError(error),
        ...extraMetadata
      })
    })
    .where(eq(processedJobs.jobId, jobId))
}

// Soft-deletes all non-unavailable chapters for the given manga ids and reclaims storage.
export const softDeleteMangaChapters = async (
  env: { STORAGE: StorageBucketBinding, DB: D1Binding },
  mangaIds: string[]
): Promise<{ chapterIds: string[] }> => {
  if (mangaIds.length === 0) {
    return { chapterIds: [] }
  }

  const db = useDrizzle(env.DB)
  const chapterIds: string[] = []

  for (let i = 0; i < mangaIds.length; i += CHAPTER_ID_CHUNK) {
    const mangaChunk = mangaIds.slice(i, i + CHAPTER_ID_CHUNK)
    const rows = await db.select({ id: chapters.id })
      .from(chapters)
      .where(and(
        inArray(chapters.mangaId, mangaChunk),
        ne(chapters.status, ChapterStatus.Unavailable)
      ))
      .all()
    chapterIds.push(...rows.map(row => row.id))
  }

  if (chapterIds.length === 0) {
    return { chapterIds: [] }
  }

  for (let i = 0; i < chapterIds.length; i += CHAPTER_ID_CHUNK) {
    const chunk = chapterIds.slice(i, i + CHAPTER_ID_CHUNK)
    await db.update(chapters)
      .set({ status: ChapterStatus.Unavailable })
      .where(inArray(chapters.id, chunk))
  }

  await purgeChapterStorage(env, chapterIds)
  return { chapterIds }
}

// Repairs chapters left behind by manga soft-deletes before cascade cleanup existed.
export const reconcileOrphanedChaptersForDeletedManga = async (
  env: { STORAGE: StorageBucketBinding, DB: D1Binding }
): Promise<{ mangaIds: string[], chapterIds: string[] }> => {
  const db = useDrizzle(env.DB)
  const rows = await db.select({ mangaId: chapters.mangaId })
    .from(chapters)
    .innerJoin(manga, eq(chapters.mangaId, manga.id))
    .where(and(
      isNotNull(manga.deletedAt),
      ne(chapters.status, ChapterStatus.Unavailable)
    ))
    .all()

  const mangaIds = [...new Set(rows.map(row => row.mangaId))]
  const { chapterIds } = await softDeleteMangaChapters(env, mangaIds)
  return { mangaIds, chapterIds }
}

// Reclaims R2 objects + hard-deletes page rows for chapters being soft-deleted.
// Cascade FK only fires on chapter HARD delete, so callers that mark chapters
// Unavailable (status update) must invoke this to avoid orphaned storage.
// Skips pages whose r2_key is NULL (legacy external-URL pages).
// Both the SELECT and DELETE chunk against D1's 100-param-per-statement cap
// (a takedown on a long-running series can soft-delete 100+ chapters at once).
const R2_DELETE_CONCURRENCY = 5
const CHAPTER_ID_CHUNK = 90

export const purgeChapterStorage = async (
  env: { STORAGE: StorageBucketBinding, DB: D1Binding },
  chapterIds: string[]
): Promise<void> => {
  if (chapterIds.length === 0) return
  const db = useDrizzle(env.DB)

  const keysToDelete: string[] = []
  for (let i = 0; i < chapterIds.length; i += CHAPTER_ID_CHUNK) {
    const chunk = chapterIds.slice(i, i + CHAPTER_ID_CHUNK)
    const rows = await db.select({ r2Key: pages.r2Key })
      .from(pages)
      .where(inArray(pages.chapterId, chunk))
      .all()
    for (const row of rows) {
      if (typeof row.r2Key === 'string' && row.r2Key.length > 0) {
        keysToDelete.push(row.r2Key)
      }
    }
  }

  if (!env.STORAGE.delete) {
    console.warn(JSON.stringify({
      level: 'warn',
      message: 'STORAGE.delete unavailable; R2 objects orphaned',
      count: keysToDelete.length
    }))
  } else {
    for (let i = 0; i < keysToDelete.length; i += R2_DELETE_CONCURRENCY) {
      const batch = keysToDelete.slice(i, i + R2_DELETE_CONCURRENCY)
      await Promise.all(batch.map(key =>
        env.STORAGE.delete!(key).catch((err) => {
          console.warn(JSON.stringify({
            level: 'warn',
            message: 'R2 delete failed',
            key,
            error: String(err)
          }))
        })
      ))
    }
  }

  for (let i = 0; i < chapterIds.length; i += CHAPTER_ID_CHUNK) {
    const chunk = chapterIds.slice(i, i + CHAPTER_ID_CHUNK)
    await db.delete(pages).where(inArray(pages.chapterId, chunk))
  }
}
