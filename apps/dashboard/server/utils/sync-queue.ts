import type { H3Event } from 'h3'

import { handleDownloadPages } from '../services/download-pages'
import { handleExtractZip } from '../services/extract-zip'
import { handleImportManga } from '../services/import-manga'
import { handleResolveFallback } from '../services/resolve-fallback'
import { handleSyncChapters } from '../services/sync-chapters'
import type { D1Binding } from './drizzle'
import { createInlineQueuePool } from './inline-queue-pool'
import { isDownloadQueueMessage, queueBindingForMessage } from './queue-routing'
import {
  getCloudflareStorageEnv,
  getDatabaseFromEvent,
  getStorageFromEvent,
  getSyncDownloadQueueFromEvent,
  getSyncQueueFromEvent,
  type CacheKvBinding,
  type QueueBinding,
  type StorageBucketBinding,
  type SyncQueueMessage
} from './storage'

export type SyncQueueRuntimeEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  SYNC_QUEUE: QueueBinding
  SYNC_DOWNLOAD_QUEUE: QueueBinding
  CACHE?: CacheKvBinding
}

/** Full queue worker env from an HTTP handler — includes the download queue binding. */
export function getSyncQueueRuntimeEnvFromEvent(event: H3Event): SyncQueueRuntimeEnv {
  const cfEnv = getCloudflareStorageEnv(event)
  return {
    DB: getDatabaseFromEvent(event),
    STORAGE: getStorageFromEvent(event),
    SYNC_QUEUE: getSyncQueueFromEvent(event),
    SYNC_DOWNLOAD_QUEUE: getSyncDownloadQueueFromEvent(event),
    ...(cfEnv.CACHE ? { CACHE: cfEnv.CACHE } : {})
  }
}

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

const downloadInlinePool = createInlineQueuePool(getInlineQueueConcurrency())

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
  const bindingName = queueBindingForMessage(message)
  const binding = env[bindingName]
  if (!binding) {
    throw new Error(
      `Queue binding ${bindingName} is required for message type ${message.type}`
    )
  }

  await binding.send(message)

  if (!shouldProcessQueueInline()) {
    return
  }

  const run = () => processSyncQueueMessage(env, message)

  if (isDownloadQueueMessage(message)) {
    downloadInlinePool.schedule(run)
    return
  }

  await run()
}
