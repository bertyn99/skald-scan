import { describe, expect, it, vi } from 'vitest'
import {
  createIngestSourceHopFetch,
  INGEST_SOURCE_PROXY_HEADER,
  INGEST_SOURCE_PROXY_PATH
} from '../socks-hop'

describe('createIngestSourceHopFetch', () => {
  it('posts matching hosts to ingest and returns tagged upstream responses', async () => {
    const hop = vi.fn(async () => new Response('<html/>', {
      status: 200,
      headers: {
        [INGEST_SOURCE_PROXY_HEADER]: '1',
        'content-type': 'text/html'
      }
    }))

    const fetch = createIngestSourceHopFetch({
      ingestOrigin: 'https://ingest.example',
      secret: 's3cret',
      hostnames: ['weebcentral.com'],
      baseFetch: hop as unknown as typeof globalThis.fetch
    })

    const response = await fetch('https://cdn.weebcentral.com/page.jpg')
    expect(await response.text()).toBe('<html/>')
    expect(hop).toHaveBeenCalledTimes(1)
    expect(hop).toHaveBeenCalledWith(
      `https://ingest.example${INGEST_SOURCE_PROXY_PATH}`,
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('https://cdn.weebcentral.com/page.jpg')
      })
    )
  })

  it('leaves non-matching hosts on direct fetch', async () => {
    const hop = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : String(input)
      return new Response(url, { status: 200 })
    })

    const fetch = createIngestSourceHopFetch({
      ingestOrigin: 'https://ingest.example',
      secret: 's3cret',
      hostnames: ['weebcentral.com'],
      baseFetch: hop as unknown as typeof globalThis.fetch
    })

    const response = await fetch('https://api.mangadex.org/manga')
    expect(await response.text()).toBe('https://api.mangadex.org/manga')
  })

  it('throws when ingest rejects the hop', async () => {
    const hop = vi.fn(async () => new Response(JSON.stringify({ message: 'unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json' }
    }))

    const fetch = createIngestSourceHopFetch({
      ingestOrigin: 'https://ingest.example',
      secret: 'bad',
      hostnames: ['weebcentral.com'],
      baseFetch: hop as unknown as typeof globalThis.fetch
    })

    await expect(fetch('https://weebcentral.com/series/x')).rejects.toThrow(/source-proxy 401/)
  })
})
