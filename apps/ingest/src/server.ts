import { serve } from '@hono/node-server'
import { encodeJsquashNode } from '@skald-scan/ingest/encode-node'

import { createIngestApp } from './app.ts'
import { parseIngestRuntimeEnv } from './env.ts'
import { createPullState, startPullLoop } from './pull.ts'
import { createIngestRuntime } from './runtime.ts'

const config = parseIngestRuntimeEnv()
const runtime = createIngestRuntime(config, fetch, encodeJsquashNode)
const pullState = createPullState()
const app = createIngestApp(runtime, pullState)

let stopPull = () => {}

const server = serve({
  fetch: app.fetch,
  port: config.port
}, () => {
  stopPull = startPullLoop(runtime, pullState)
})

function shutdown() {
  stopPull()
  server.close()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
