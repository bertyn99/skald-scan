import { defineNitroPlugin } from 'nitropack/runtime'

import {
  processQueueBatch,
  type QueueBatch,
  type QueueHandlerEnv
} from '../utils/queue-consumer'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:queue', async ({ batch, env }) => {
    await processQueueBatch(batch as unknown as QueueBatch, env as QueueHandlerEnv)
  })
})
