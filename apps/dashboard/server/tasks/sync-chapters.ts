import { defineTask } from 'nitropack/runtime'

import { handleScheduledSync } from '../services/scheduled-sync'
import { logger } from '../utils/logger'
import type { SyncQueueRuntimeEnv } from '../utils/sync-queue'

interface CloudflareTaskContext {
  cloudflare?: {
    env?: Partial<SyncQueueRuntimeEnv> & {
      DB?: SyncQueueRuntimeEnv['DB']
      STORAGE?: SyncQueueRuntimeEnv['STORAGE']
      SYNC_QUEUE?: SyncQueueRuntimeEnv['SYNC_QUEUE']
      SYNC_DOWNLOAD_QUEUE?: SyncQueueRuntimeEnv['SYNC_DOWNLOAD_QUEUE']
    }
  }
}

export default defineTask({
  meta: { description: 'Sync manga chapters from linked sources every 30 min' },
  async run({ context }) {
    const ctx = context as CloudflareTaskContext
    const env = ctx.cloudflare?.env

    if (!env?.DB || !env.STORAGE || !env.SYNC_QUEUE || !env.SYNC_DOWNLOAD_QUEUE) {
      return { result: 'skipped: missing bindings' }
    }

    try {
      const result = await handleScheduledSync({
        DB: env.DB,
        STORAGE: env.STORAGE,
        SYNC_QUEUE: env.SYNC_QUEUE,
        SYNC_DOWNLOAD_QUEUE: env.SYNC_DOWNLOAD_QUEUE,
        ...(env.CACHE ? { CACHE: env.CACHE } : {})
      })
      return {
        result: `synced ${result.synced} manga, reclaimed ${result.reclaimed} stuck chapters`
      }
    } catch (error) {
      logger.error('sync-chapters task failed', { error: String(error) })
      return { result: `error: ${String(error)}` }
    }
  }
})
