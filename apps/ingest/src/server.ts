import { serve } from '@hono/node-server'
import { encodeJsquashNode } from '@skald-scan/ingest/encode-node'
import closeWithGrace from 'close-with-grace'

import { createIngestApp } from './app.ts'
import { parseIngestRuntimeEnv } from './env.ts'
import { createPullState, startPullLoop } from './pull.ts'
import { createIngestRuntime } from './runtime.ts'

const config = parseIngestRuntimeEnv()
const runtime = createIngestRuntime(config, fetch, encodeJsquashNode)
const pullState = createPullState()
const app = createIngestApp(runtime, pullState)

let stopPull: () => Promise<void> = async () => {}

const server = serve({
  fetch: app.fetch,
  port: config.port
}, () => {
  stopPull = startPullLoop(runtime, pullState)
})

closeWithGrace({ delay: 120_000 }, async () => {
  await stopPull()
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error)
        return
      }
      resolve()
    })
  })
})
