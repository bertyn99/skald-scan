import { initLogger, parseError } from 'evlog'
import { evlog, type EvlogVariables } from 'evlog/hono'
import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

import type { SocksProxyStatus } from '@skald-scan/sources/node'

import type { PullLoopState } from './pull-state.ts'
import type { IngestRuntime } from './runtime.ts'

initLogger({
  env: { service: 'skald-scan-ingest' },
  pretty: true
})

export function createIngestApp(
  runtime: IngestRuntime,
  state: PullLoopState,
  socks: SocksProxyStatus = { enabled: false }
) {
  const app = new Hono<EvlogVariables>()
  app.use(evlog())

  app.onError((error, c) => {
    c.get('log').error(error)
    const parsed = parseError(error)
    return c.json({
      message: parsed.message,
      why: parsed.why
    }, parsed.status as ContentfulStatusCode)
  })

  app.get('/health', (c) => {
    const ready = state.running && !state.shuttingDown
    return c.json({
      ok: ready,
      pulling: state.running,
      draining: state.shuttingDown,
      lastPullAt: state.lastPullAt,
      lastQueue: state.lastQueue,
      lastError: state.lastError,
      queue: runtime.config.downloadQueueId.slice(-8),
      socksProxy: socks.enabled
        ? { endpoint: socks.endpoint, hostnames: socks.hostnames }
        : socks.invalidUrl
          ? { error: 'invalid SOURCE_SOCKS_PROXY_URL' }
          : null
    }, ready ? 200 : 503)
  })

  return app
}
