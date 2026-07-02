import {
  processQueueBatch,
  type QueueBatch,
  type QueueHandlerEnv,
} from '../utils/queue-consumer'

interface QueuePayload {
  batch: QueueBatch
  env: QueueHandlerEnv
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:queue', async (payload: QueuePayload) => {
    await processQueueBatch(payload.batch, payload.env)
  })
})
