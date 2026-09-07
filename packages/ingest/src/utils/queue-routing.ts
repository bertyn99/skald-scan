import type { SyncQueueMessage } from './storage.ts'

export const DOWNLOAD_QUEUE_TYPES = new Set<SyncQueueMessage['type']>([
  'download-pages',
  'extract-zip'
])

export type SyncQueueBindingName = 'SYNC_QUEUE' | 'SYNC_DOWNLOAD_QUEUE'

export function queueBindingForMessage(message: SyncQueueMessage): SyncQueueBindingName {
  switch (message.type) {
    case 'import-manga':
    case 'sync-chapters':
    case 'resolve-fallback':
    case 'backfill-taxonomy':
    case 'refresh-source-seed':
    case 'recompute-manga-scores':
      return 'SYNC_QUEUE'
    case 'download-pages':
    case 'extract-zip':
      return 'SYNC_DOWNLOAD_QUEUE'
    default: {
      const unhandled: never = message
      throw new Error(`Unknown queue message type: ${(unhandled as SyncQueueMessage).type}`)
    }
  }
}

export function isDownloadQueueMessage(message: SyncQueueMessage): boolean {
  return DOWNLOAD_QUEUE_TYPES.has(message.type)
}
