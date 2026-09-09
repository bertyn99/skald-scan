import { describe, expect, it, vi } from 'vitest'

import { INGEST_SOURCE_PROXY_HEADER, INGEST_SOURCE_PROXY_PATH } from '@skald-scan/sources'

import { createIngestApp } from '../app.ts'
import { parseIngestRuntimeEnv } from '../env.ts'
import { createPullState } from '../pull-state.ts'
import { createIngestRuntime } from '../runtime.ts'

const env = parseIngestRuntimeEnv({
  CF_ACCOUNT_ID: 'acct',
  CF_API_TOKEN: 'token',
  CF_DOWNLOAD_QUEUE_ID: '0123456789abcdef',
  CF_DOWNLOAD_DLQ_ID: 'dlq-id',
  CF_D1_DATABASE_ID: 'd1-id',
  CF_KV_NAMESPACE_ID: 'kv-id',
  R2_ACCESS_KEY_ID: 'r2-key',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET: 'bucket'
})

function appWithProxy(sourceFetch: typeof fetch) {
  const runtime = createIngestRuntime(env)
  const state = createPullState()
  state.running = true
  return createIngestApp(runtime, state, { enabled: false }, {
    sourceFetch,
    sourceProxySecret: 's3cret'
  })
}

describe('ingest source-proxy', () => {
  it('404s when no secret is configured', async () => {
    const runtime = createIngestRuntime(env)
    const state = createPullState()
    state.running = true
    const app = createIngestApp(runtime, state)
    const res = await app.request(INGEST_SOURCE_PROXY_PATH, { method: 'POST' })
    expect(res.status).toBe(404)
  })

  it('401s on a bad bearer token', async () => {
    const app = appWithProxy(vi.fn() as unknown as typeof fetch)
    const res = await app.request(INGEST_SOURCE_PROXY_PATH, {
      method: 'POST',
      headers: {
        authorization: 'Bearer nope',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ url: 'https://weebcentral.com/x', method: 'GET', headers: {} })
    })
    expect(res.status).toBe(401)
  })

  it('forwards allowlisted hosts through sourceFetch', async () => {
    const sourceFetch = vi.fn(async () => new Response('<img/>', {
      status: 200,
      headers: { 'content-type': 'text/html' }
    }))
    const app = appWithProxy(sourceFetch as unknown as typeof fetch)
    const res = await app.request(INGEST_SOURCE_PROXY_PATH, {
      method: 'POST',
      headers: {
        authorization: 'Bearer s3cret',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        url: 'https://cdn.weebcentral.com/page.jpg',
        method: 'GET',
        headers: { Referer: 'https://weebcentral.com/' }
      })
    })
    expect(res.status).toBe(200)
    expect(res.headers.get(INGEST_SOURCE_PROXY_HEADER)).toBe('1')
    expect(await res.text()).toBe('<img/>')
    expect(sourceFetch).toHaveBeenCalledTimes(1)
    expect(sourceFetch).toHaveBeenCalledWith(
      'https://cdn.weebcentral.com/page.jpg',
      expect.any(Object)
    )
  })

  it('rejects hosts outside the SOCKS allowlist', async () => {
    const sourceFetch = vi.fn()
    const app = appWithProxy(sourceFetch as unknown as typeof fetch)
    const res = await app.request(INGEST_SOURCE_PROXY_PATH, {
      method: 'POST',
      headers: {
        authorization: 'Bearer s3cret',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        url: 'https://api.mangadex.org/manga',
        method: 'GET',
        headers: {}
      })
    })
    expect(res.status).toBe(403)
    expect(sourceFetch).not.toHaveBeenCalled()
  })
})
