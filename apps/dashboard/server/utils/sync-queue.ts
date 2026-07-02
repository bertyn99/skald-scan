import { handleDownloadPages } from '../services/download-pages'
import { handleExtractZip } from '../services/extract-zip'
import { handleImportManga } from '../services/import-manga'
import { handleResolveFallback } from '../services/resolve-fallback'
import { handleSyncChapters } from '../services/sync-chapters'
import type { D1Binding } from './drizzle'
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

function shouldProcessQueueInline(): boolean {
  return import.meta.dev && process.env.NODE_ENV !== 'test'
}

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

  await processSyncQueueMessage(env, message)
}
