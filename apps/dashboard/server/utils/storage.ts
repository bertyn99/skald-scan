import { buildPageR2Key, UserRole } from '@skald-scan/shared'
import { createError, getQuery, getRouterParam, readBody, type H3Event } from 'h3'
import type * as z from 'zod'

import type { D1Binding } from './drizzle'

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

export type BackfillTaxonomyQueueMessage = {
  type: 'backfill-taxonomy'
  jobId: string
  mangaIds: string[]
}

export type RefreshSourceSeedQueueMessage = {
  type: 'refresh-source-seed'
  jobId: string
  mangaId: string
  sourceId: string
  sourceMangaId: string
}

export type RecomputeMangaScoresQueueMessage = {
  type: 'recompute-manga-scores'
  jobId: string
  mangaIds: string[]
}

export type SyncQueueMessage
  = | ExtractZipQueueMessage
    | ImportMangaQueueMessage
    | SyncChaptersQueueMessage
    | DownloadPagesQueueMessage
    | ResolveFallbackQueueMessage
    | BackfillTaxonomyQueueMessage
    | RefreshSourceSeedQueueMessage
    | RecomputeMangaScoresQueueMessage

type QueueBinding = {
  send: (
    message: SyncQueueMessage,
    options?: { delaySeconds?: number }
  ) => Promise<void>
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
  delete?: (keys: string | string[]) => Promise<void>
  list?: (options?: {
    prefix?: string
    cursor?: string
    limit?: number
    delimiter?: string
    include?: Array<'httpMetadata' | 'customMetadata'>
  }) => Promise<{
    objects: Array<{
      key: string
      size: number
      uploaded: Date | string | number
      httpMetadata?: { contentType?: string }
    }>
    truncated: boolean
    cursor?: string | null
    delimitedPrefixes: string[]
  }>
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
  R2_BUCKET_NAME?: string
  CLOUDFLARE_ACCOUNT_ID?: string
  CLOUDFLARE_API_TOKEN?: string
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

export const requireAuthenticatedSession = async (event: H3Event) => {
  const session = process.env.VITEST
    ? readInjectedSession(event)
    : await requireUserSession(event)
  if (session.user?.disabled) {
    throw createError({ statusCode: 403, statusMessage: 'Account disabled' })
  }
  return session
}

export const requireAdminRole = async (event: H3Event) => {
  const session = process.env.VITEST
    ? readInjectedSession(event, { role: 'admin' })
    : await requireUserSession(event, { user: { role: UserRole.Admin } })
  if (session.user?.disabled) {
    throw createError({ statusCode: 403, statusMessage: 'Account disabled' })
  }
  return session
}

function readInjectedSession(event: H3Event, match?: { role: 'admin' }) {
  const session = event.context.authSession
  if (!session?.session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }
  if (match?.role && session.user?.role !== match.role) {
    throw createError({ statusCode: 403, statusMessage: 'Access denied' })
  }
  return session
}

export const isCatalogAdmin = (event: H3Event): boolean => {
  return event.context.authSession?.user?.role === 'admin'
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

export function parseWithSchema<S extends z.ZodType>(
  schema: S,
  data: unknown,
  fallbackMessage: string
): z.infer<S> {
  const result = schema.safeParse(data)
  if (!result.success) {
    const first = result.error.issues[0]
    throw createError({
      statusCode: 400,
      statusMessage: first?.message ?? fallbackMessage,
      data: { issues: result.error.issues }
    })
  }
  return result.data
}

/**
 * Zod-schema `readValidatedBody`. Tests inject `event.context.body`; otherwise
 * this calls h3 `readBody` and does not catch parse errors (malformed JSON stays 400).
 */
export async function readValidatedBody<S extends z.ZodType>(
  event: H3Event,
  schema: S
): Promise<z.infer<S>> {
  const ctx = event.context as H3Event['context'] & { body?: unknown }
  const body = 'body' in ctx
    ? ctx.body
    : await readBody<unknown>(event)
  return parseWithSchema(schema, body ?? {}, 'Invalid request body')
}

/** Zod-schema `getValidatedQuery`. Tests inject `event.context.query`. */
export async function getValidatedQuery<S extends z.ZodType>(
  event: H3Event,
  schema: S
): Promise<z.infer<S>> {
  return parseWithSchema(schema, readEventQuery(event), 'Invalid query parameters')
}

export function requireEventParam(event: H3Event, name: string): string {
  const value = readEventParam(event, name)
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw createError({ statusCode: 400, statusMessage: `${name} is required` })
  }
  return value
}

export {
  cancelQueueJob,
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
  findJobsForChapter,
  findProcessingJobsForChapter,
  getPrimarySourceRow,
  isJobClaimStale,
  STUCK_JOB_CUTOFF_MS,
  type CancelQueueJobResult,
  type JobClaimContext
} from './queue-jobs'

export {
  purgeChapterPartialPages,
  purgeChapterStorage,
  purgeR2BaseKeys,
  reconcileOrphanedChaptersForDeletedManga,
  softDeleteMangaChapters
} from './chapter-operations'
