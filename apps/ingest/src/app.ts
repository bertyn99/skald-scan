import { initLogger, parseError } from 'evlog'
import { evlog, type EvlogVariables } from 'evlog/hono'
import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

import { INGEST_SOURCE_PROXY_PATH, type IngestSourceProxyRequest } from '@skald-scan/sources'
import type { SocksProxyStatus } from '@skald-scan/sources/node'

import { DEFAULT_INGEST_PULL_PARALLELISM } from './env.ts'
import type { PullLoopState } from './pull-state.ts'
import type { IngestRuntime } from './runtime.ts'
import {
  proxySourceRequest,
  sourceProxyHostnames,
  sourceProxySecretsMatch
} from './source-proxy.ts'

initLogger({
  env: { service: 'skald-scan-ingest' },
  pretty: true
})

export type IngestSourceProxyOptions = {
  sourceFetch?: typeof fetch
  sourceProxySecret?: string
}

export function createIngestApp(
  runtime: IngestRuntime,
  state: PullLoopState,
  socks: SocksProxyStatus = { enabled: false },
  proxy: IngestSourceProxyOptions = {}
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
      pull: {
        batchSize: runtime.config.pullBatchSize,
        concurrency: runtime.config.pullConcurrency,
        idleMs: runtime.config.pullIdleMs,
        waveSourceCap: DEFAULT_INGEST_PULL_PARALLELISM,
        messagesPulled: state.messagesPulled,
        messagesHandled: state.messagesHandled,
        lastBatchSize: state.lastBatchSize
      },
      queue: runtime.config.downloadQueueId.slice(-8),
      socksProxy: socks.enabled
        ? { endpoint: socks.endpoint, hostnames: socks.hostnames }
        : socks.invalidUrl
          ? { error: 'invalid SOURCE_SOCKS_PROXY_URL' }
          : null,
      sourceProxy: Boolean(proxy.sourceProxySecret)
    }, ready ? 200 : 503)
  })

  app.post(INGEST_SOURCE_PROXY_PATH, async (c) => {
    const expected = proxy.sourceProxySecret?.trim()
    if (!expected) {
      return c.json({ message: 'not found' }, 404)
    }

    const auth = c.req.header('authorization') ?? ''
    const provided = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!sourceProxySecretsMatch(expected, provided)) {
      return c.json({ message: 'unauthorized' }, 401)
    }

    let body: IngestSourceProxyRequest
    try {
      body = await c.req.json<IngestSourceProxyRequest>()
    } catch {
      return c.json({ message: 'invalid json' }, 400)
    }
    if (!body?.url || typeof body.url !== 'string') {
      return c.json({ message: 'url required' }, 400)
    }

    const sourceFetch = proxy.sourceFetch ?? globalThis.fetch
    return proxySourceRequest(body, sourceFetch, sourceProxyHostnames())
  })

  return app
}
