import { serve } from '@hono/node-server'
import { encodeJsquashNode, warmNodeJsquash } from '@skald-scan/ingest/encode-node'
import { configureSources, getSources } from '@skald-scan/ingest'
import { getSocksProxyStatus, resolveFetchFromEnv } from '@skald-scan/sources/node'
import closeWithGrace from 'close-with-grace'

import { createIngestApp } from './app.ts'
import { parseIngestRuntimeEnv } from './env.ts'
import { loadMonorepoEnv } from './load-env.ts'
import { createPullState, startPullLoop } from './pull.ts'
import { createIngestRuntime } from './runtime.ts'

loadMonorepoEnv()

process.on('unhandledRejection', (reason) => {
  console.error('[ingest] unhandledRejection', reason)
})

let socksFetch: typeof fetch | undefined
try {
  socksFetch = resolveFetchFromEnv()
  configureSources(socksFetch ? { fetch: socksFetch } : {})
} catch (err) {
  console.error('[ingest] SOCKS proxy failed to start', err)
  process.exit(1)
}

const socks = getSocksProxyStatus()
if (socks.enabled) {
  console.info(
    `[ingest] SOCKS ${socks.endpoint} → ${socks.hostnames?.join(', ')}`
  )
} else if (socks.invalidUrl) {
  console.error('[ingest] SOURCE_SOCKS_PROXY_* is set but the proxy URL is invalid')
  process.exit(1)
}

getSources()

const config = parseIngestRuntimeEnv()
console.info(
  `[ingest] pull batch=${config.pullBatchSize} concurrency=${config.pullConcurrency} idle=${config.pullIdleMs}ms`
)
void warmNodeJsquash().catch((err) => {
  console.warn('[ingest] jSquash warmup failed', err)
})
const runtime = createIngestRuntime(config, fetch, encodeJsquashNode)
const pullState = createPullState()
const app = createIngestApp(runtime, pullState, socks, {
  sourceFetch: socksFetch ?? globalThis.fetch,
  sourceProxySecret: process.env.INGEST_SOURCE_PROXY_SECRET?.trim()
})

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
