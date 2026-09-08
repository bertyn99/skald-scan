import { describe, expect, it, vi } from 'vitest'

import { parseIngestRuntimeEnv } from '../env.ts'
import { createPullState, startPullLoop } from '../pull.ts'
import { createIngestRuntime } from '../runtime.ts'

const env = parseIngestRuntimeEnv({
  CF_ACCOUNT_ID: 'acct',
  CF_API_TOKEN: 'token',
  CF_DOWNLOAD_QUEUE_ID: 'queue-id',
  CF_DOWNLOAD_DLQ_ID: 'dlq-id',
  CF_D1_DATABASE_ID: 'd1-id',
  CF_KV_NAMESPACE_ID: 'kv-id',
  R2_ACCESS_KEY_ID: 'r2-key',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET: 'bucket',
  INGEST_PULL_IDLE_MS: '50'
})

describe('startPullLoop', () => {
  it('drains the current turn then marks health as shutting down', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      result: { messages: [] }
    }), { status: 200 }))
    const runtime = createIngestRuntime(env, fetchImpl)
    const state = createPullState()
    const stop = startPullLoop(runtime, state)

    await vi.waitFor(() => {
      expect(state.running).toBe(true)
    })

    await stop()
    expect(state.shuttingDown).toBe(true)
    expect(state.running).toBe(false)
  })
})
