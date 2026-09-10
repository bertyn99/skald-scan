import type { D1Binding } from './drizzle.ts'
import type { EncodeIngestedPage } from './store-ingested-page.ts'

export type { EncodeIngestedPage }

export type ExtractZipQueueMessage = {
  type: 'extract-zip'
  jobId: string
  mangaId: string
  chapterId: string
  tempR2Key: string
  pageOrder?: string[]
}

export type DownloadPagesQueueMessage = {
  type: 'download-pages'
  jobId: string
  mangaId: string
  chapterId: string
  sourceId: string
  sourceChapterId: string
}

export type IngestQueueMessage = ExtractZipQueueMessage | DownloadPagesQueueMessage

export function isIngestQueueMessage(body: unknown): body is IngestQueueMessage {
  if (body == null || typeof body !== 'object') {
    return false
  }
  const type = (body as { type?: unknown }).type
  return type === 'download-pages' || type === 'extract-zip'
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

export type ResolveFallbackQueueMessage = {
  type: 'resolve-fallback'
  jobId: string
  mangaId: string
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
  = | IngestQueueMessage
    | ImportMangaQueueMessage
    | SyncChaptersQueueMessage
    | ResolveFallbackQueueMessage
    | BackfillTaxonomyQueueMessage
    | RefreshSourceSeedQueueMessage
    | RecomputeMangaScoresQueueMessage

export type QueueBinding = {
  send: (
    message: IngestQueueMessage,
    options?: { delaySeconds?: number }
  ) => Promise<void>
}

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

export type IngestEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  SYNC_DOWNLOAD_QUEUE: QueueBinding
  CACHE?: CacheKvBinding
  BETTER_AUTH_URL?: string
  encodeIngestedPage?: EncodeIngestedPage
}

export { buildPageR2Key, buildCoverR2Key, buildTempZipR2Key } from '@skald-scan/shared'

export {
  cancelQueueJob,
  claimQueueJob,
  completeQueueJob,
  failQueueJob,
  findJobsForChapter,
  findProcessingJobsForChapter,
  isJobClaimStale,
  STUCK_JOB_CUTOFF_MS,
  type CancelQueueJobResult,
  type JobClaimContext
} from './queue-jobs.ts'

export {
  purgeChapterPartialPages,
  purgeChapterStorage,
  purgeR2BaseKeys
} from './chapter-operations.ts'
