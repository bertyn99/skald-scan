import type { H3Event } from 'h3'

import { dispatchMessage, type QueueHandlerEnv } from './handler-registry'

import { isDownloadQueueMessage, queueBindingForMessage } from './queue-routing'
import {
  getCloudflareStorageEnv,
  getDatabaseFromEvent,
  getStorageFromEvent,
  getSyncDownloadQueueFromEvent,
  getSyncQueueFromEvent,
  type SyncQueueMessage
} from './storage'

// Alias for backward compat — services import SyncQueueRuntimeEnv from here.
// The canonical type lives in handler-registry.ts as QueueHandlerEnv.
export type SyncQueueRuntimeEnv = QueueHandlerEnv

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

function shouldProcessQueueInline(): boolean {
  return import.meta.dev && process.env.NODE_ENV !== 'test'
}

export type DispatchQueueOptions = {
  delaySeconds?: number
}

export async function dispatchSyncQueueMessage(
  env: SyncQueueRuntimeEnv,
  message: SyncQueueMessage,
  options?: DispatchQueueOptions
): Promise<void> {
  const bindingName = queueBindingForMessage(message)
  const binding = env[bindingName]
  if (!binding) {
    throw new Error(
      `Queue binding ${bindingName} is required for message type ${message.type}`
    )
  }

  const delaySeconds = options?.delaySeconds
  if (delaySeconds && delaySeconds > 0) {
    await binding.send(message, { delaySeconds })
  } else {
    await binding.send(message)
  }

  if (!shouldProcessQueueInline()) {
    return
  }

  // Download messages are consumed by the ingest Worker — never inline-dispatch.
  if (isDownloadQueueMessage(message)) {
    return
  }

  await dispatchMessage(message, env)
}

// Re-export dispatchMessage for any callers that imported it via sync-queue
// before the handler-registry refactor.
export { dispatchMessage } from './handler-registry'
