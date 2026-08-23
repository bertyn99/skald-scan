import { defineTask } from 'nitropack/runtime'

import { admitDownloadWave } from '../utils/download-wave'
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
  meta: { description: 'Admit due Pending Chapters onto the Download wave' },
  async run({ context }) {
    const ctx = context as CloudflareTaskContext
    const env = ctx.cloudflare?.env

    if (!env?.DB || !(env.SYNC_DOWNLOAD_QUEUE || env.SYNC_QUEUE)) {
      return { result: 'skipped: missing bindings' }
    }

    try {
      const result = await admitDownloadWave({
        DB: env.DB,
        ...(env.STORAGE ? { STORAGE: env.STORAGE } : {}),
        ...(env.SYNC_QUEUE ? { SYNC_QUEUE: env.SYNC_QUEUE } : {}),
        ...(env.SYNC_DOWNLOAD_QUEUE ? { SYNC_DOWNLOAD_QUEUE: env.SYNC_DOWNLOAD_QUEUE } : {}),
        ...(env.CACHE ? { CACHE: env.CACHE } : {})
      })
      return {
        result: `admitted ${result.dispatched} chapters`
      }
    } catch (error) {
      logger.error('admit-download-wave task failed', { error: String(error) })
      return { result: `error: ${String(error)}` }
    }
  }
})
