import { defineEventHandler } from 'h3'

import { logger } from '../utils/logger'

export default defineEventHandler(async (event) => {
  if (event.path.startsWith('/api/auth')) {
    return
  }

  const start = Date.now()

  event.waitUntil(
    Promise.resolve().then(() => {
      const durationMs = Date.now() - start
      const status = event.node?.res?.statusCode ?? 200

      logger.info('request', {
        method: event.method,
        path: event.path,
        durationMs,
        status
      })
    })
  )
})
