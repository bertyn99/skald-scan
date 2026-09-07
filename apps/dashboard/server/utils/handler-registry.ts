import { handleBackfillTaxonomy } from '../services/backfill-taxonomy'
import { handleImportManga } from '../services/import-manga'
import { handleRecomputeMangaScores } from '../services/recompute-manga-scores'
import { handleRefreshSourceSeed } from '../services/refresh-source-seed'
import { handleResolveFallback } from '../services/resolve-fallback'
import { handleSyncChapters } from '../services/sync-chapters'

import { logger } from './logger'

import type { D1Binding } from './drizzle'
import type { CacheKvBinding, QueueBinding, StorageBucketBinding, SyncQueueMessage } from './storage'

// Unified env shape for both production queue consumer and dev inline processing.
// Previously duplicated as QueueHandlerEnv (queue-consumer.ts) and
// SyncQueueRuntimeEnv (sync-queue.ts) — identical shapes, different names.
export type QueueHandlerEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  SYNC_QUEUE: QueueBinding
  SYNC_DOWNLOAD_QUEUE: QueueBinding
  CACHE?: CacheKvBinding
}

type MessageHandler<T extends SyncQueueMessage = SyncQueueMessage> = (
  message: T,
  env: QueueHandlerEnv
) => Promise<void>

// Single source of truth for message-type → handler dispatch.
// Both queue-consumer.ts (production Cloudflare Queue path) and
// sync-queue.ts (dev inline processing) import this map — adding a new
// message type only requires one entry here plus the handler service.
const handlerRegistry: {
  [K in SyncQueueMessage['type']]: MessageHandler<Extract<SyncQueueMessage, { type: K }>>
} = {
  'import-manga': handleImportManga,
  'sync-chapters': handleSyncChapters,
  'download-pages': async (message) => {
    logger.error('Stale download-pages message on dashboard after ingest peel', {
      jobId: message.jobId,
      chapterId: message.chapterId
    })
  },
  'extract-zip': async (message) => {
    logger.error('Stale extract-zip message on dashboard after ingest peel', {
      jobId: message.jobId,
      chapterId: message.chapterId
    })
  },
  'resolve-fallback': handleResolveFallback,
  'backfill-taxonomy': handleBackfillTaxonomy,
  'refresh-source-seed': handleRefreshSourceSeed,
  'recompute-manga-scores': handleRecomputeMangaScores
}

/**
 * Dispatch a queue message to the appropriate handler.
 * Includes runtime type-guard validation (defense-in-depth against malformed
 * messages from misconfigured producers or malicious binding holders).
 * Throws on unknown or malformed message types.
 */
export async function dispatchMessage(
  message: SyncQueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  if (!isQueueMessageShape(message)) {
    throw new Error(`Invalid queue message shape for type=${String((message as { type?: unknown }).type ?? '<missing>')}`)
  }

  const handler = handlerRegistry[message.type]
  if (!handler) {
    // Unreachable: handlerRegistry is exhaustive over SyncQueueMessage['type'].
    // Guard retained as defense-in-depth for future type additions that forget
    // to register a handler.
    throw new Error(`No handler registered for queue message type: ${message.type}`)
  }
  await (handler as MessageHandler)(message, env)
}

// Runtime type guard for queue messages. Verifies the common shape (type + jobId)
// plus per-type required fields. Returns false on any malformed payload.
function isQueueMessageShape(message: unknown): message is SyncQueueMessage {
  if (typeof message !== 'object' || message === null) return false
  const m = message as Record<string, unknown>
  if (typeof m.type !== 'string' || typeof m.jobId !== 'string') return false
  switch (m.type) {
    case 'import-manga':
      return typeof m.sourceId === 'string' && typeof m.sourceMangaId === 'string'
    case 'sync-chapters':
      return typeof m.mangaId === 'string' && typeof m.sourceId === 'string' && typeof m.sourceMangaId === 'string'
    case 'download-pages':
      return typeof m.mangaId === 'string' && typeof m.chapterId === 'string'
        && typeof m.sourceId === 'string' && typeof m.sourceChapterId === 'string'
    case 'extract-zip':
      return typeof m.mangaId === 'string' && typeof m.chapterId === 'string' && typeof m.tempR2Key === 'string'
    case 'resolve-fallback':
      return typeof m.mangaId === 'string'
    case 'backfill-taxonomy':
      return Array.isArray(m.mangaIds)
    case 'refresh-source-seed':
      return typeof m.mangaId === 'string' && typeof m.sourceId === 'string' && typeof m.sourceMangaId === 'string'
    case 'recompute-manga-scores':
      return Array.isArray(m.mangaIds)
    default:
      return false
  }
}
