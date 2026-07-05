import { handleDownloadPages } from '../services/download-pages'
import { handleExtractZip } from '../services/extract-zip'
import { handleImportManga } from '../services/import-manga'
import { handleResolveFallback } from '../services/resolve-fallback'
import { handleSyncChapters } from '../services/sync-chapters'
import type { D1Binding } from './drizzle'
import { createInlineQueuePool } from './inline-queue-pool'
import type { CacheKvBinding, StorageBucketBinding, SyncQueueMessage } from './storage'

type QueueBinding = {
  send: (message: SyncQueueMessage) => Promise<void>
}

export type SyncQueueRuntimeEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  SYNC_QUEUE: QueueBinding
  CACHE?: CacheKvBinding
}

const INLINE_POOL_MESSAGE_TYPES = new Set<SyncQueueMessage['type']>([
  'download-pages'
])

const DEFAULT_INLINE_QUEUE_CONCURRENCY = 3

function shouldProcessQueueInline(): boolean {
  return import.meta.dev && process.env.NODE_ENV !== 'test'
}

function getInlineQueueConcurrency(): number {
  const parsed = Number.parseInt(process.env.SKALD_QUEUE_INLINE_CONCURRENCY ?? '', 10)
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed
  }
  return DEFAULT_INLINE_QUEUE_CONCURRENCY
}

const inlineQueuePool = createInlineQueuePool(getInlineQueueConcurrency())

async function processSyncQueueMessage(
  env: SyncQueueRuntimeEnv,
  message: SyncQueueMessage
): Promise<void> {
  switch (message.type) {
    case 'import-manga':
      await handleImportManga(message, env)
      break
    case 'sync-chapters':
      await handleSyncChapters(message, env)
      break
    case 'download-pages':
      await handleDownloadPages(message, env)
      break
    case 'resolve-fallback':
      await handleResolveFallback(message, env)
      break
    case 'extract-zip':
      await handleExtractZip(message, env)
      break
    default: {
      const unhandled: never = message
      throw new Error(`Unknown queue message type: ${(unhandled as SyncQueueMessage).type}`)
    }
  }
}

export async function dispatchSyncQueueMessage(
  env: SyncQueueRuntimeEnv,
  message: SyncQueueMessage
): Promise<void> {
  await env.SYNC_QUEUE.send(message)

  if (!shouldProcessQueueInline()) {
    return
  }

  const run = () => processSyncQueueMessage(env, message)

  if (INLINE_POOL_MESSAGE_TYPES.has(message.type)) {
    inlineQueuePool.schedule(run)
    return
  }

  await run()
}
