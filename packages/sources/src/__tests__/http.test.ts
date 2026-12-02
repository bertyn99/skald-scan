import { describe, it, expect, vi } from 'vitest'
import { HttpClient, fetchText, fetchJson, assertOk, assertStatus, SKALD_USER_AGENT, BROWSER_USER_AGENT } from '../http'
import { SourceError } from '../types'

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Create a mock fetch that returns canned responses based on URL matching. */
function createMockFetch(
  responses: Record<string, { status?: number; body?: string; headers?: Record<string, string> }>,
): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const canned = responses[url]
    if (!canned) {
      return new Response('Not found', { status: 404, statusText: 'Not Found' })
    }
    return new Response(canned.body ?? '', {
      status: canned.status ?? 200,
      headers: canned.headers ?? { 'Content-Type': 'text/html' },
    })
  }) as unknown as typeof fetch
}

/** Create a mock fetch that always fails with a network error. */
function createFailingFetch(): typeof fetch {
  return vi.fn(async () => {
    throw new TypeError('fetch failed: ECONNREFUSED')
  }) as unknown as typeof fetch
}

/**
 * Cloudflare Workers host `fetch` throws if invoked as a method on an
 * unrelated object (`this.fetchFn(url)` → Illegal invocation).
 */
function createWorkersHostFetch(handler: typeof fetch): typeof fetch {
  return function workersFetch(this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    if (this !== undefined && this !== null && this !== globalThis) {
      throw new TypeError(
        'Illegal invocation: function called with incorrect `this` reference. See https://developers.cloudflare.com/workers/observability/errors/#illegal-invocation-errors for details.'
      )
    }
    return handler(input, init)
  } as typeof fetch
}

// ─── HttpClient constructor ───────────────────────────────────────────────

describe('HttpClient', () => {
  describe('constructor', () => {
    it('accepts custom fetch for injection', () => {
      const mockFetch = createMockFetch({})
      const client = new HttpClient({ fetch: mockFetch })
      expect(client).toBeDefined()
    })

    it('uses default timeout when not specified', () => {
      const client = new HttpClient({})
      expect(client).toBeDefined()
    })

    it('accepts default headers', () => {
      const client = new HttpClient({
        headers: { 'User-Agent': 'test-agent' },
      })
      expect(client).toBeDefined()
    })
  })

  // ─── request() ─────────────────────────────────────────────────────────

  describe('request()', () => {
    it('returns native Response on success', async () => {
      const mockFetch = createMockFetch({
        'https://example.com/page': { body: '<html>Hi</html>', status: 200 },
      })
      const client = new HttpClient({ fetch: mockFetch })
      const response = await client.request('https://example.com/page')
      expect(response).toBeInstanceOf(Response)
      expect(response.ok).toBe(true)
      expect(await response.text()).toBe('<html>Hi</html>')
    })

    it('merges default + per-request headers', async () => {
      let capturedInit: RequestInit | undefined
      const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedInit = init
        return new Response('ok')
      }) as unknown as typeof fetch

      const client = new HttpClient({
        fetch: mockFetch,
        headers: { 'User-Agent': 'default-ua', Accept: 'text/html' },
      })
      await client.request('https://example.com', {
        headers: { 'X-Custom': 'custom-val', Accept: 'application/json' },
      })

      const headers = capturedInit?.headers as Record<string, string>
      expect(headers['User-Agent']).toBe('default-ua')
      expect(headers['X-Custom']).toBe('custom-val')
      // Per-request header overrides default
      expect(headers.Accept).toBe('application/json')
    })

    it('wraps network errors in SourceError', async () => {
      const client = new HttpClient({ fetch: createFailingFetch(), retry: 0 })
      await expect(client.request('https://example.com')).rejects.toThrow(SourceError)
      await expect(client.request('https://example.com')).rejects.toMatchObject({
        code: 'UPSTREAM_ERROR',
      })
    })

    it('does not call fetch as a method (Workers Illegal invocation)', async () => {
      const mockFetch = createWorkersHostFetch(createMockFetch({
        'https://www.mangahere.cc/manga/psyren/v03/c019/chapterfun.ashx': {
          body: 'ok',
          status: 200
        }
      }))
      const client = new HttpClient({ fetch: mockFetch })
      const url = 'https://www.mangahere.cc/manga/psyren/v03/c019/chapterfun.ashx'
      const response = await client.request(url)
      expect(response.ok).toBe(true)
      expect(await response.text()).toBe('ok')
    })
  })

  // ─── get() ─────────────────────────────────────────────────────────────

  describe('get()', () => {
    it('returns ofetch raw response with status and _data', async () => {
      const mockFetch = createMockFetch({
        'https://example.com/api': {
          body: JSON.stringify({ ok: true }),
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      })
      const client = new HttpClient({ fetch: mockFetch })
      const response = await client.get('https://example.com/api', { responseType: 'json' })
      expect(response.status).toBe(200)
      expect(response._data).toEqual({ ok: true })
    })

    it('returns text response with responseType text', async () => {
      const mockFetch = createMockFetch({
        'https://example.com/page': { body: 'plain text', status: 200 },
      })
      const client = new HttpClient({ fetch: mockFetch })
      const response = await client.get('https://example.com/page', { responseType: 'text' })
      expect(response._data).toBe('plain text')
    })

    it('wraps network errors in SourceError', async () => {
      const client = new HttpClient({ fetch: createFailingFetch() })
      await expect(client.get('https://example.com')).rejects.toThrow(SourceError)
    })

    it('does not call fetch as a method (Workers Illegal invocation)', async () => {
      const mockFetch = createWorkersHostFetch(createMockFetch({
        'https://example.com/page': { body: 'plain text', status: 200 }
      }))
      const client = new HttpClient({ fetch: mockFetch })
      const response = await client.get('https://example.com/page', { responseType: 'text' })
      expect(response._data).toBe('plain text')
    })
  })
})

// ─── fetchText() ───────────────────────────────────────────────────────────

describe('fetchText()', () => {
  it('returns response body as text', async () => {
    const mockFetch = createMockFetch({
      'https://example.com/page': { body: '<html>Hello</html>', status: 200 },
    })
    const client = new HttpClient({ fetch: mockFetch })
    const text = await fetchText(client, 'https://example.com/page', { label: 'Test' })
    expect(text).toBe('<html>Hello</html>')
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const mockFetch = createMockFetch({
      'https://example.com': { body: 'rate limited', status: 429 },
    })
    const client = new HttpClient({ fetch: mockFetch })
    await expect(fetchText(client, 'https://example.com', { label: 'Test' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    })
  })

  it('maps 404 to NOT_FOUND', async () => {
    const mockFetch = createMockFetch({})
    const client = new HttpClient({ fetch: mockFetch })
    await expect(fetchText(client, 'https://example.com/missing', { label: 'Test' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it('maps 500 to UPSTREAM_ERROR', async () => {
    const mockFetch = createMockFetch({
      'https://example.com': { body: 'server error', status: 500 },
    })
    const client = new HttpClient({ fetch: mockFetch })
    await expect(fetchText(client, 'https://example.com', { label: 'Test' })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    })
  })
})

// ─── fetchJson() ───────────────────────────────────────────────────────────

describe('fetchJson()', () => {
  it('returns parsed JSON', async () => {
    const mockFetch = createMockFetch({
      'https://example.com/api': {
        body: JSON.stringify({ name: 'test', count: 42 }),
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      },
    })
    const client = new HttpClient({ fetch: mockFetch })
    const data = await fetchJson<{ name: string; count: number }>(
      client,
      'https://example.com/api',
      { label: 'Test' },
    )
    expect(data.name).toBe('test')
    expect(data.count).toBe(42)
  })

  it('maps 404 to NOT_FOUND', async () => {
    const mockFetch = createMockFetch({})
    const client = new HttpClient({ fetch: mockFetch })
    await expect(
      fetchJson(client, 'https://example.com/missing', { label: 'Test' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

// ─── assertOk() / assertStatus() ───────────────────────────────────────────

describe('assertOk()', () => {
  it('passes for 2xx', () => {
    expect(() => assertOk(new Response('ok', { status: 200 }), 'Test')).not.toThrow()
    expect(() => assertOk(new Response('ok', { status: 201 }), 'Test')).not.toThrow()
    expect(() => assertOk(new Response(null, { status: 204 }), 'Test')).not.toThrow()
  })

  it('throws RATE_LIMITED for 429', () => {
    try {
      assertOk(new Response('', { status: 429 }), 'Test')
      expect.fail('should have thrown')
    } catch (err) {
      expect(err).toBeInstanceOf(SourceError)
      expect((err as SourceError).code).toBe('RATE_LIMITED')
    }
  })

  it('throws NOT_FOUND for 404', () => {
    try {
      assertOk(new Response('', { status: 404 }), 'Test')
      expect.fail('should have thrown')
    } catch (err) {
      expect(err).toBeInstanceOf(SourceError)
      expect((err as SourceError).code).toBe('NOT_FOUND')
    }
  })

  it('throws UPSTREAM_ERROR for 500', () => {
    try {
      assertOk(new Response('', { status: 500 }), 'Test')
      expect.fail('should have thrown')
    } catch (err) {
      expect(err).toBeInstanceOf(SourceError)
      expect((err as SourceError).code).toBe('UPSTREAM_ERROR')
    }
  })
})

describe('assertStatus()', () => {
  it('passes for 200-299', () => {
    for (let s = 200; s <= 299; s++) {
      expect(() => assertStatus(s, 'Test')).not.toThrow()
    }
  })
})

// ─── Constants ─────────────────────────────────────────────────────────────

describe('Constants', () => {
  it('SKALD_USER_AGENT is a non-empty string', () => {
    expect(SKALD_USER_AGENT).toBeTruthy()
    expect(SKALD_USER_AGENT).toContain('skald-scan')
  })

  it('BROWSER_USER_AGENT looks like a browser UA', () => {
    expect(BROWSER_USER_AGENT).toContain('Mozilla')
  })
})
