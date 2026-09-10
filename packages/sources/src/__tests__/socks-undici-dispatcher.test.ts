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

  it('uses a separate Socks5ProxyAgent per destination host', async () => {
    const direct = vi.fn(async () => new Response('direct'))
    const fetch = createSocksRoutedFetch({
      proxyUrl: 'socks5://user:pass@proxy.test:1080',
      hostnames: ['weebcentral.com', 'lowee.us'],
      baseFetch: direct as unknown as typeof globalThis.fetch
    })

    expect(constructed).toEqual([])

    await fetch('https://weebcentral.com/chapters/abc')
    await fetch('https://official.lowee.us/manga/Eleceed/0001-001.png')
    await fetch('https://weebcentral.com/series/x')

    expect(constructed).toEqual([
      'socks5://user:pass@proxy.test:1080',
      'socks5://user:pass@proxy.test:1080'
    ])
    const dispatchers = fetchMock.mock.calls.map(call => (call[1] as { dispatcher: unknown }).dispatcher)
    expect(dispatchers[0]).not.toBe(dispatchers[1])
    expect(dispatchers[2]).toBe(dispatchers[0])
    expect(direct).not.toHaveBeenCalled()
  })
})
