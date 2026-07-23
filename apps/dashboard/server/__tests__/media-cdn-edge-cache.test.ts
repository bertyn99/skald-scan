import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

import {
  buildChapterPageEdgeCacheRequests,
  putMediaEdgeCache,
  purgeMediaEdgeCache,
  withMediaEdgeCache,
} from '../utils/media-cdn-edge-cache'

describe('media-cdn-edge-cache', () => {
  const match = vi.fn()
  const put = vi.fn()
  const del = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('caches', {
      default: { match, put, delete: del },
    })
    match.mockReset()
    put.mockReset()
    del.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns edge HIT without calling loader', async () => {
    const body = new Uint8Array([1, 2, 3])
    match.mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Content-Type': 'image/webp',
        },
      })
    )

    const cacheRequest = new Request(
      'https://dash.test/api/manga/m1/chapters/c1/pages/1?w=800',
      { method: 'GET' }
    )

    const loader = vi.fn()
    const response = await withMediaEdgeCache(
      {} as never,
      loader,
      { enabled: true, cacheRequest }
    )

    expect(loader).not.toHaveBeenCalled()
    expect(response?.headers.get('X-Skald-Edge-Cache')).toBe('HIT')
  })

  it('stores MISS responses with immutable cache-control', async () => {
    match.mockResolvedValue(undefined)

    const cacheRequest = new Request(
      'https://dash.test/api/manga/m1/chapters/c1/pages/1?w=800',
      { method: 'GET' }
    )

    const response = await withMediaEdgeCache(
      {} as never,
      async () =>
        new Response(new Uint8Array([9]), {
          status: 200,
          headers: {
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Content-Type': 'image/webp',
          },
        }),
      { enabled: true, cacheRequest }
    )

    expect(put).toHaveBeenCalledTimes(1)
    expect(response?.headers.get('X-Skald-Edge-Cache')).toBe('MISS')
  })

  it('does not cache non-immutable responses', async () => {
    const request = new Request('https://dash.test/x')
    const response = new Response('x', {
      status: 200,
      headers: { 'Cache-Control': 'private, max-age=0' },
    })

    await putMediaEdgeCache(request, response)
    expect(put).not.toHaveBeenCalled()
  })

  it('skips cache when disabled', async () => {
    await withMediaEdgeCache(
      {} as never,
      async () =>
        new Response('x', {
          status: 200,
          headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
        }),
      { enabled: false, cacheRequest: new Request('https://dash.test/x') }
    )

    expect(match).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('builds purge requests for allowlisted transform queries', () => {
    const requests = buildChapterPageEdgeCacheRequests(
      'https://dash.test',
      'm1',
      'c1',
      2
    )
    expect(requests.length).toBeGreaterThan(10)
    expect(requests[0]?.url).toContain('/api/manga/m1/chapters/c1/pages/2')
    expect(requests.some((r) => r.url.includes('w=800'))).toBe(true)
  })

  it('purges via caches.default.delete', async () => {
    del.mockResolvedValue(true)
    const request = new Request('https://dash.test/x?w=400')
    await purgeMediaEdgeCache(request)
    expect(del).toHaveBeenCalledWith(request)
  })
})
