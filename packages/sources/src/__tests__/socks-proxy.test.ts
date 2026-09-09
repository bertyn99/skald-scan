import { describe, expect, it, vi } from 'vitest'
import {
  createSocksRoutedFetch,
  DEFAULT_SOCKS_PROXY_HOSTS,
  hostnameUsesSocksProxy,
  resolveFetchFromEnv
} from '../socks-proxy'

function createRecordingFetch(label: string): typeof fetch {
  return vi.fn(async () => new Response(label, { status: 200 })) as typeof fetch
}

describe('hostnameUsesSocksProxy', () => {
  it('matches configured hosts case-insensitively', () => {
    expect(hostnameUsesSocksProxy('WeebCentral.com', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('cdn.flamecomics.xyz', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('api.mangadex.org', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(false)
  })
})

describe('createSocksRoutedFetch', () => {
  it('uses proxied fetch only for listed hostnames', async () => {
    const direct = createRecordingFetch('direct')
    const proxied = createRecordingFetch('proxied')

    const fetch = createSocksRoutedFetch({
      proxyUrl: 'socks5://user:pass@proxy.test:1080',
      hostnames: ['weebcentral.com'],
      baseFetch: direct,
      createProxiedFetch: () => proxied
    })

    const wc = await fetch('https://weebcentral.com/chapters/abc/images')
    const md = await fetch('https://api.mangadex.org/manga')

    expect(await wc.text()).toBe('proxied')
    expect(await md.text()).toBe('direct')
    expect(proxied).toHaveBeenCalledTimes(1)
    expect(direct).toHaveBeenCalledTimes(1)
  })
})

describe('resolveFetchFromEnv', () => {
  it('returns undefined when SOURCE_SOCKS_PROXY_URL is unset', () => {
    expect(resolveFetchFromEnv({})).toBeUndefined()
  })

  it('returns routed fetch when proxy URL is set on Node', () => {
    const fetch = resolveFetchFromEnv({
      SOURCE_SOCKS_PROXY_URL: 'socks5://user:pass@proxy.test:1080',
      SOURCE_SOCKS_PROXY_HOSTS: 'weebcentral.com'
    })
    expect(fetch).toBeTypeOf('function')
  })
})
