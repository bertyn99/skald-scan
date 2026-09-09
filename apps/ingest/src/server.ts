import { serve } from '@hono/node-server'
import { encodeJsquashNode } from '@skald-scan/ingest/encode-node'
import { getSources } from '@skald-scan/ingest'
import { getSocksProxyStatus } from '@skald-scan/sources/node'
import closeWithGrace from 'close-with-grace'

import { createIngestApp } from './app.ts'
import { parseIngestRuntimeEnv } from './env.ts'
import { loadMonorepoEnv } from './load-env.ts'
import { createPullState, startPullLoop } from './pull.ts'
import { createIngestRuntime } from './runtime.ts'

loadMonorepoEnv()

const socks = getSocksProxyStatus()
if (socks.enabled) {
  console.info(
    `[ingest] SOCKS ${socks.endpoint} → ${socks.hostnames?.join(', ')}`
  )
} else if (socks.invalidUrl) {
  console.warn('[ingest] SOURCE_SOCKS_PROXY_* is set but the proxy URL is invalid')
}

// Warm the sources singleton so SOCKS-backed fetch is ready before the first job.
getSources()

const config = parseIngestRuntimeEnv()
const runtime = createIngestRuntime(config, fetch, encodeJsquashNode)
const pullState = createPullState()
const app = createIngestApp(runtime, pullState, socks)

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
