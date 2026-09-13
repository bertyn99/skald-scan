import { describe, expect, it, vi } from 'vitest'

import { fetchR2BucketUsage } from '../utils/r2-bucket-usage'

describe('fetchR2BucketUsage', () => {
  it('returns null when credentials are missing', async () => {
    await expect(fetchR2BucketUsage({
      accountId: '',
      apiToken: 'token',
      bucketName: 'bucket'
    })).resolves.toBeNull()
  })

  it('parses the Cloudflare usage API payload', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        result: {
          end: '2026-09-13T10:00:00.000Z',
          payloadSize: '10600000000',
          metadataSize: '1200',
          objectCount: '83263'
        }
      })
    })

    await expect(fetchR2BucketUsage({
      accountId: 'acct',
      apiToken: 'token',
      bucketName: 'skald-scan-prod-manga',
      fetch
    })).resolves.toEqual({
      payloadBytes: 10_600_000_000,
      metadataBytes: 1200,
      objectCount: 83_263,
      updatedAt: '2026-09-13T10:00:00.000Z'
    })
  })

  it('returns null on API errors', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false })

    await expect(fetchR2BucketUsage({
      accountId: 'acct',
      apiToken: 'token',
      bucketName: 'bucket',
      fetch
    })).resolves.toBeNull()
  })
})
