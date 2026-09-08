import { describe, expect, it } from 'vitest'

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

describe('ingest health', () => {
  it('returns 503 until the pull loop is running', async () => {
    const runtime = createIngestRuntime(env)
    const state = createPullState()
    const app = createIngestApp(runtime, state)
    const res = await app.request('/health')
    expect(res.status).toBe(503)
  })

  it('returns 200 while pulling', async () => {
    const runtime = createIngestRuntime(env)
    const state = createPullState()
    state.running = true
    const app = createIngestApp(runtime, state)
    const res = await app.request('/health')
    expect(res.status).toBe(200)
    const body = await res.json() as { pulling: boolean, queue: string }
    expect(body.pulling).toBe(true)
    expect(body.queue).toBe('89abcdef')
  })

  it('returns 503 while draining', async () => {
    const runtime = createIngestRuntime(env)
    const state = createPullState()
    state.running = true
    state.shuttingDown = true
    const app = createIngestApp(runtime, state)
    const res = await app.request('/health')
    expect(res.status).toBe(503)
    const body = await res.json() as { draining: boolean, pulling: boolean }
    expect(body.draining).toBe(true)
    expect(body.pulling).toBe(true)
  })
})
