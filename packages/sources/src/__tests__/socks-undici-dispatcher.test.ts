import { beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.hoisted(() => vi.fn(
  async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('ok', { status: 200 })
))
const constructed = vi.hoisted(() => [] as string[])

vi.mock('undici', () => ({
  Socks5ProxyAgent: class {
    constructor(url: string) {
      constructed.push(url)
    }
  },
  fetch: (input: RequestInfo | URL, init?: RequestInit) => fetchMock(input, init)
}))

import { createSocksRoutedFetch } from '../socks-proxy'

describe('createUndiciSocksFetch dispatcher', () => {
  beforeEach(() => {
    fetchMock.mockClear()
    constructed.length = 0
  })

  it('constructs Socks5ProxyAgent immediately and passes it as dispatcher', async () => {
    const direct = vi.fn(async () => new Response('direct'))
    const fetch = createSocksRoutedFetch({
      proxyUrl: 'socks5://user:pass@proxy.test:1080',
      hostnames: ['weebcentral.com'],
      baseFetch: direct as unknown as typeof globalThis.fetch
    })

    expect(constructed).toEqual(['socks5://user:pass@proxy.test:1080'])

    await fetch('https://weebcentral.com/chapters/abc')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://weebcentral.com/chapters/abc',
      expect.objectContaining({ dispatcher: expect.anything() })
    )
    expect(direct).not.toHaveBeenCalled()
  })
})
