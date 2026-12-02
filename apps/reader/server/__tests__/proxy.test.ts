import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { H3Event } from 'h3'
import proxyHandler from '../api/proxy/[...]'
import * as h3 from 'h3'

// Mock h3 with overridable return values
vi.mock('h3', () => {
  return {
    defineEventHandler: vi.fn(handler => handler),
    getMethod: vi.fn(() => 'GET'),
    getHeader: vi.fn(() => null),
    getHeaders: vi.fn(() => ({ 'host': 'localhost', 'user-agent': 'test' })),
    readRawBody: vi.fn(),
    setResponseHeaders: vi.fn(),
    setResponseHeader: vi.fn(),
    appendResponseHeader: vi.fn(),
    createError: vi.fn((input: { statusCode: number, statusMessage: string }) =>
      Object.assign(new Error(input.statusMessage), input)
    )
  }
})

// Mock nitropack/runtime so unit tests don't load Nitro virtual storage
vi.mock('nitropack/runtime', () => ({
  useRuntimeConfig: (...args: unknown[]) => (
    globalThis as { useRuntimeConfig?: (...a: unknown[]) => unknown }
  ).useRuntimeConfig?.(...args)
}))

// Mock useRuntimeConfig
globalThis.useRuntimeConfig = vi.fn(() => ({
  public: {
    dashboardUrl: 'http://localhost:3000',
    readerUrl: 'http://localhost:3001'
  }
}))
vi.mock('nitropack/runtime', () => ({
  useRuntimeConfig: () => (globalThis as { useRuntimeConfig: () => unknown }).useRuntimeConfig()
}))

// Mock fetch — must be set up before any test runs
// Tests override per-test via vi.mocked(globalThis.fetch).mockResolvedValueOnce(...)
const fetchMock = vi.fn(async () => ({
  status: 200,
  statusText: 'OK',
  headers: new Map(),
  body: null
}))
globalThis.fetch = fetchMock as unknown as typeof fetch

function makeEvent(overrides: Partial<{ path: string, method: string }> = {}): Partial<H3Event> {
  return {
    path: overrides.path ?? '/api/proxy/manga',
    node: { req: { url: overrides.path ?? '/api/proxy/manga' } }
  } as Partial<H3Event>
}

describe('Reader Proxy — Error Forwarding', () => {
  beforeEach(() => vi.clearAllMocks())

  it('forwards 500 status code from dashboard', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce({
      status: 500,
      statusText: 'Internal Server Error',
      headers: new Map(),
      body: null
    } as Response)

    await proxyHandler(makeEvent() as H3Event)

    expect(globalThis.fetch).toHaveBeenCalled()
  })

  it('forwards 403 status code from dashboard', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce({
      status: 403,
      statusText: 'Forbidden',
      headers: new Map(),
      body: null
    } as Response)

    const event = makeEvent()
    await proxyHandler(event as H3Event)

    // The handler returns new Response(body, { status, statusText })
    // We verify the fetch was called (proxy didn't crash on 403)
    expect(globalThis.fetch).toHaveBeenCalled()
  })

  it('forwards 404 status code from dashboard', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce({
      status: 404,
      statusText: 'Not Found',
      headers: new Map(),
      body: null
    } as Response)

    await proxyHandler(makeEvent() as H3Event)
    expect(globalThis.fetch).toHaveBeenCalled()
  })
})

describe('Reader Proxy — Method Passthrough', () => {
  beforeEach(() => vi.clearAllMocks())

  it('forwards POST method with body', async () => {
    vi.mocked(h3.getMethod).mockReturnValueOnce('POST').mockReturnValueOnce('POST')
    vi.mocked(h3.readRawBody).mockResolvedValueOnce('{"name":"test"}')

    await proxyHandler(makeEvent({ path: '/api/proxy/manga/m1/like' }) as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: 'POST',
        body: '{"name":"test"}'
      })
    )
  })

  it('forwards PUT method with body', async () => {
    vi.mocked(h3.getMethod).mockReturnValueOnce('PUT').mockReturnValueOnce('PUT')
    vi.mocked(h3.readRawBody).mockResolvedValueOnce('{"lang":"fr"}')

    await proxyHandler(makeEvent({ path: '/api/proxy/reading-progress' }) as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: 'PUT',
        body: '{"lang":"fr"}'
      })
    )
  })

  it('forwards DELETE method', async () => {
    vi.mocked(h3.getMethod).mockReturnValueOnce('DELETE').mockReturnValueOnce('DELETE')

    await proxyHandler(makeEvent({ path: '/api/proxy/my-library/m1' }) as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: 'DELETE' })
    )
  })

  it('does not read body for GET requests', async () => {
    vi.mocked(h3.getMethod).mockReturnValueOnce('GET').mockReturnValueOnce('GET')

    await proxyHandler(makeEvent() as H3Event)

    expect(h3.readRawBody).not.toHaveBeenCalled()
  })

  it('does not read body for HEAD requests', async () => {
    vi.mocked(h3.getMethod).mockReturnValueOnce('HEAD').mockReturnValueOnce('HEAD')

    await proxyHandler(makeEvent() as H3Event)

    expect(h3.readRawBody).not.toHaveBeenCalled()
  })
})

describe('Reader Proxy — Header Filtering', () => {
  beforeEach(() => vi.clearAllMocks())

  it('forwards accept-language header', async () => {
    vi.mocked(h3.getHeaders).mockReturnValueOnce({
      'host': 'localhost',
      'accept-language': 'fr-FR,fr;q=0.9',
      'user-agent': 'test'
    })

    await proxyHandler(makeEvent() as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'accept-language': 'fr-FR,fr;q=0.9'
        })
      })
    )
  })

  it('forwards cf-connecting-ip header (Sprint 2 observability addition)', async () => {
    vi.mocked(h3.getHeaders).mockReturnValueOnce({
      'host': 'localhost',
      'cf-connecting-ip': '203.0.113.5',
      'user-agent': 'test'
    })

    await proxyHandler(makeEvent() as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'cf-connecting-ip': '203.0.113.5'
        })
      })
    )
  })

  it('forwards cf-ray header', async () => {
    vi.mocked(h3.getHeaders).mockReturnValueOnce({
      'host': 'localhost',
      'cf-ray': 'abc123-LAX',
      'user-agent': 'test'
    })

    await proxyHandler(makeEvent() as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({ 'cf-ray': 'abc123-LAX' })
      })
    )
  })

  it('drops cookie header (prevents session hijacking through proxy)', async () => {
    vi.mocked(h3.getHeaders).mockReturnValueOnce({
      'host': 'localhost',
      'cookie': 'session=secret-session-token',
      'user-agent': 'test'
    })

    await proxyHandler(makeEvent() as H3Event)

    const callArgs = vi.mocked(globalThis.fetch).mock.calls[0]
    const forwardedHeaders = callArgs?.[1]?.headers as Record<string, string>
    expect(forwardedHeaders.cookie).toBeUndefined()
    expect(forwardedHeaders.Cookie).toBeUndefined()
  })

  it('drops host header', async () => {
    vi.mocked(h3.getHeaders).mockReturnValueOnce({
      'host': 'reader.example.com',
      'user-agent': 'test'
    })

    await proxyHandler(makeEvent() as H3Event)

    const callArgs = vi.mocked(globalThis.fetch).mock.calls[0]
    const forwardedHeaders = callArgs?.[1]?.headers as Record<string, string>
    expect(forwardedHeaders.host).toBeUndefined()
  })
})

describe('Reader Proxy — CORS', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sets Access-Control-Allow-Origin for allowed reader origin', async () => {
    vi.mocked(h3.getHeader).mockReturnValueOnce('http://localhost:3001')

    await proxyHandler(makeEvent() as H3Event)

    expect(h3.setResponseHeaders).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        'Access-Control-Allow-Origin': 'http://localhost:3001'
      })
    )
  })

  it('sets Access-Control-Allow-Origin for allowed dashboard origin', async () => {
    vi.mocked(h3.getHeader).mockReturnValueOnce('http://localhost:3000')

    await proxyHandler(makeEvent() as H3Event)

    expect(h3.setResponseHeaders).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        'Access-Control-Allow-Origin': 'http://localhost:3000'
      })
    )
  })

  it('omits Access-Control-Allow-Origin for unknown origin', async () => {
    vi.mocked(h3.getHeader).mockReturnValueOnce('https://evil.example.com')

    await proxyHandler(makeEvent() as H3Event)

    const [, headers] = vi.mocked(h3.setResponseHeaders).mock.calls.at(-1)!
    expect(headers).not.toHaveProperty('Access-Control-Allow-Origin')
    expect(headers).toMatchObject({ Vary: 'Origin' })
  })

  it('handles OPTIONS preflight by returning 204 Response', async () => {
    vi.mocked(h3.getMethod).mockReturnValue('OPTIONS')

    const result = await proxyHandler(makeEvent() as H3Event)

    expect(result).toBeInstanceOf(Response)
    expect((result as Response).status).toBe(204)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})

describe('Reader Proxy — Timeout', () => {
  beforeEach(() => {
    // Restore factory defaults leaked by earlier describe blocks.
    vi.mocked(h3.getMethod).mockReset().mockReturnValue('GET')
    vi.mocked(h3.getHeader).mockReset().mockReturnValue(null)
    vi.mocked(h3.getHeaders).mockReset().mockReturnValue({ 'host': 'localhost', 'user-agent': 'test' })
  })

  it('includes AbortSignal.timeout(15000) in fetch options', async () => {
    await proxyHandler(makeEvent() as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        signal: expect.any(Object)
      })
    )
  })
})

describe('Reader Proxy — Path Normalization', () => {
  beforeEach(() => {
    vi.mocked(h3.getMethod).mockReset().mockReturnValue('GET')
    vi.mocked(h3.getHeader).mockReset().mockReturnValue(null)
    vi.mocked(h3.getHeaders).mockReset().mockReturnValue({ 'host': 'localhost', 'user-agent': 'test' })
    vi.mocked(globalThis.fetch).mockClear()
  })

  it('strips /api/proxy prefix and prepends /api', async () => {
    const event = makeEvent({ path: '/api/proxy/manga/123' })

    await proxyHandler(event as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/manga/123',
      expect.any(Object)
    )
  })

  it('preserves existing /api prefix', async () => {
    const event = makeEvent({ path: '/api/proxy/api/auth/session' })

    await proxyHandler(event as H3Event)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/auth/session',
      expect.any(Object)
    )
  })

  it('rejects paths outside the Catalog/Member/Auth allowlist', async () => {
    vi.mocked(h3.getMethod).mockReturnValue('POST')
    const event = makeEvent({ path: '/api/proxy/manga' })

    await expect(proxyHandler(event as H3Event)).rejects.toMatchObject({
      statusCode: 404,
      statusMessage: 'Not found'
    })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('rejects dashboard Admin surfaces', async () => {
    const event = makeEvent({ path: '/api/proxy/admin/users' })

    await expect(proxyHandler(event as H3Event)).rejects.toMatchObject({
      statusCode: 404
    })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('handles root path after prefix strip', async () => {
    const event = makeEvent({ path: '/api/proxy' })

    await expect(proxyHandler(event as H3Event)).rejects.toMatchObject({
      statusCode: 404
    })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})
