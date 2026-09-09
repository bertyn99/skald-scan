import { describe, expect, it, vi } from 'vitest'
import {
  createSocksRoutedFetch,
  DEFAULT_SOCKS_PROXY_HOSTS,
  hostnameUsesSocksProxy,
  normalizeSocksProxyUrl,
  resolveFetchFromEnv,
  resolveSocksProxyUrl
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

describe('normalizeSocksProxyUrl', () => {
  it('upgrades socks5 to socks5h for remote DNS', () => {
    expect(normalizeSocksProxyUrl('socks5://user:pass@proxy.test:1080'))
      .toBe('socks5h://user:pass@proxy.test:1080')
  })

  it('fixes socks5 URLs missing // after the scheme', () => {
    expect(normalizeSocksProxyUrl('socks5:user:pass@stockholm.se.socks.nordhold.net:1080'))
      .toBe('socks5h://user:pass@stockholm.se.socks.nordhold.net:1080')
  })
})

describe('resolveSocksProxyUrl', () => {
  it('builds URL from discrete env vars with encoding', () => {
    expect(resolveSocksProxyUrl({
      SOURCE_SOCKS_PROXY_HOST: 'stockholm.se.socks.nordhold.net',
      SOURCE_SOCKS_PROXY_PORT: '1080',
      SOURCE_SOCKS_PROXY_USER: 'svc user',
      SOURCE_SOCKS_PROXY_PASSWORD: 'p@ss'
    })).toBe('socks5h://svc%20user:p%40ss@stockholm.se.socks.nordhold.net:1080')
  })
})

describe('createSocksRoutedFetch with Request input', () => {
  it('routes Request objects through the proxied fetch', async () => {
    const direct = createRecordingFetch('direct')
    const proxied = vi.fn(async () => new Response('proxied', { status: 200 })) as typeof fetch

    const fetch = createSocksRoutedFetch({
      proxyUrl: 'socks5h://user:pass@proxy.test:1080',
      hostnames: ['weebcentral.com'],
      baseFetch: direct,
      createProxiedFetch: () => proxied
    })

    const request = new Request('https://weebcentral.com/chapters/abc/images')
    const response = await fetch(request)
    expect(await response.text()).toBe('proxied')
    expect(proxied).toHaveBeenCalledTimes(1)
    const [url] = proxied.mock.calls[0]!
    expect(url).toBe('https://weebcentral.com/chapters/abc/images')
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
