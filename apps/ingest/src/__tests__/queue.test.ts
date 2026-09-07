import { describe, expect, it, vi } from 'vitest'

import { pullQueueMessages } from '../queue.ts'

describe('pullQueueMessages', () => {
  it('maps Cloudflare pull payloads into ingest jobs', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      result: {
        messages: [{
          id: 'msg-1',
          lease_id: 'lease-1',
          attempts: 2,
          body: {
            type: 'download-pages',
            jobId: 'job-1',
            mangaId: 'manga-1',
            chapterId: 'ch-1',
            sourceId: 'mangadex',
            sourceChapterId: 'src-1'
          }
        }]
      }
    }), { status: 200 }))

    const pulled = await pullQueueMessages(
      { accountId: 'acct', token: 'token', fetch: fetchImpl },
      'queue-id',
      { batchSize: 1, visibilityTimeoutMs: 1000 }
    )

    expect(pulled).toEqual([{
      id: 'msg-1',
      leaseId: 'lease-1',
      attempts: 2,
      body: {
        type: 'download-pages',
        jobId: 'job-1',
        mangaId: 'manga-1',
        chapterId: 'ch-1',
        sourceId: 'mangadex',
        sourceChapterId: 'src-1'
      }
    }])
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('keeps the lease for unparseable bodies so the loop can ack them', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      result: {
        messages: [{
          id: 'msg-bad',
          lease_id: 'lease-bad',
          attempts: 1,
          body: { type: 'sync-chapters', jobId: 'job-bad' }
        }]
      }
    }), { status: 200 }))

    const pulled = await pullQueueMessages(
      { accountId: 'acct', token: 'token', fetch: fetchImpl },
      'queue-id',
      { batchSize: 1, visibilityTimeoutMs: 1000 }
    )

    expect(pulled).toEqual([{
      id: 'msg-bad',
      leaseId: 'lease-bad',
      attempts: 1,
      body: null
    }])
  })
})
