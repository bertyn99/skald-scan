import { describe, expect, it } from 'vitest'

import { parseIngestRuntimeEnv } from '../env.ts'

const validEnv = {
  CF_ACCOUNT_ID: 'acct',
  CF_API_TOKEN: 'token',
  CF_DOWNLOAD_QUEUE_ID: 'queue-id',
  CF_DOWNLOAD_DLQ_ID: 'dlq-id',
  CF_D1_DATABASE_ID: 'd1-id',
  CF_KV_NAMESPACE_ID: 'kv-id',
  R2_ACCESS_KEY_ID: 'r2-key',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET: 'skald-scan-prod-manga'
}

describe('parseIngestRuntimeEnv', () => {
  it('reads required Coolify secrets and defaults PORT', () => {
    const parsed = parseIngestRuntimeEnv(validEnv)
    expect(parsed.port).toBe(3000)
    expect(parsed.downloadQueueId).toBe('queue-id')
    expect(parsed.r2Endpoint).toBe('https://acct.r2.cloudflarestorage.com')
    expect(parsed.visibilityTimeoutMs).toBe(15 * 60 * 1000)
    expect(parsed.pullBatchSize).toBe(6)
    expect(parsed.pullConcurrency).toBe(6)
    expect(parsed.pullIdleMs).toBe(500)
  })

  it('reads INGEST_PULL_BATCH_SIZE when set', () => {
    const parsed = parseIngestRuntimeEnv({
      ...validEnv,
      INGEST_PULL_BATCH_SIZE: '5'
    })
    expect(parsed.pullBatchSize).toBe(5)
    expect(parsed.pullConcurrency).toBe(5)
  })

  it('reads INGEST_PULL_CONCURRENCY independently of batch size', () => {
    const parsed = parseIngestRuntimeEnv({
      ...validEnv,
      INGEST_PULL_BATCH_SIZE: '5',
      INGEST_PULL_CONCURRENCY: '2'
    })
    expect(parsed.pullBatchSize).toBe(5)
    expect(parsed.pullConcurrency).toBe(2)
  })

  it('uses explicit R2 endpoint and account when set', () => {
    const parsed = parseIngestRuntimeEnv({
      ...validEnv,
      R2_ACCOUNT_ID: 'r2acct',
      R2_ENDPOINT: 'https://r2.example.com/',
      PORT: '8080'
    })
    expect(parsed.port).toBe(8080)
    expect(parsed.r2AccountId).toBe('r2acct')
    expect(parsed.r2Endpoint).toBe('https://r2.example.com')
  })

  it('throws when a required secret is missing', () => {
    expect(() => parseIngestRuntimeEnv({
      ...validEnv,
      CF_DOWNLOAD_QUEUE_ID: ''
    })).toThrow('Missing required env CF_DOWNLOAD_QUEUE_ID')
  })
})
