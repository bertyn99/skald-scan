import { Socks5ProxyAgent } from 'undici'
import { describe, expect, it, vi } from 'vitest'
import {
  createSocksRoutedFetch,
  DEFAULT_SOCKS_PROXY_HOSTS,
  hostnameUsesSocksProxy,
  normalizeSocksProxyUrl,
  resolveFetchFromEnv,
  resolveSocksProxyHosts,
  resolveSocksProxyUrl
} from '../socks-proxy'

function createRecordingFetch(label: string): typeof fetch {
  return vi.fn(async () => new Response(label, { status: 200 })) as typeof fetch
}

describe('hostnameUsesSocksProxy', () => {
  it('matches listed hosts and their subdomains', () => {
    expect(hostnameUsesSocksProxy('WeebCentral.com', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('cdn.flamecomics.xyz', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('images.weebcentral.com', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('scans.lastation.us', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('official.lowee.us', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('cdn1.comicknew.pictures', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(true)
    expect(hostnameUsesSocksProxy('api.mangadex.org', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(false)
    expect(hostnameUsesSocksProxy('weebcentral.com.evil.test', DEFAULT_SOCKS_PROXY_HOSTS)).toBe(false)
  })
})

describe('resolveSocksProxyHosts', () => {
  it('merges extras onto defaults instead of replacing them', () => {
    const hosts = resolveSocksProxyHosts({
      SOURCE_SOCKS_PROXY_HOSTS: 'weebcentral.com,other.example'
    })
    expect(hosts).toContain('weebcentral.com')
    expect(hosts).toContain('flamecomics.xyz')
    expect(hosts).toContain('other.example')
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
    const cdn = await fetch('https://cdn.weebcentral.com/page1.jpg')
    const md = await fetch('https://api.mangadex.org/manga')

    expect(await wc.text()).toBe('proxied')
    expect(await cdn.text()).toBe('proxied')
    expect(await md.text()).toBe('direct')
    expect(proxied).toHaveBeenCalledTimes(2)
    expect(direct).toHaveBeenCalledTimes(1)
  })
})

describe('normalizeSocksProxyUrl', () => {
  it('keeps socks5 URLs for undici Socks5ProxyAgent', () => {
    expect(normalizeSocksProxyUrl('socks5://user:pass@proxy.test:1080'))
      .toBe('socks5://user:pass@proxy.test:1080')
  })

  it('rewrites socks5h to socks5 (undici rejects socks5h)', () => {
    expect(normalizeSocksProxyUrl('socks5h://user:pass@proxy.test:1080'))
      .toBe('socks5://user:pass@proxy.test:1080')
  })

  it('fixes socks5 URLs missing // after the scheme', () => {
    expect(normalizeSocksProxyUrl('socks5:user:pass@stockholm.se.socks.nordhold.net:1080'))
      .toBe('socks5://user:pass@stockholm.se.socks.nordhold.net:1080')
  })

  it('produces a URL undici Socks5ProxyAgent accepts', () => {
    const url = normalizeSocksProxyUrl('socks5h://user:pass@proxy.test:1080')
    expect(() => new Socks5ProxyAgent(url)).not.toThrow()
  })
})

describe('resolveSocksProxyUrl', () => {
  it('builds URL from discrete env vars with encoding', () => {
    expect(resolveSocksProxyUrl({
      SOURCE_SOCKS_PROXY_HOST: 'stockholm.se.socks.nordhold.net',
      SOURCE_SOCKS_PROXY_PORT: '1080',
      SOURCE_SOCKS_PROXY_USER: 'svc user',
      SOURCE_SOCKS_PROXY_PASSWORD: 'p@ss'
    })).toBe('socks5://svc%20user:p%40ss@stockholm.se.socks.nordhold.net:1080')
  })
})

describe('createSocksRoutedFetch with Request input', () => {
  it('routes Request objects through the proxied fetch', async () => {
    const direct = createRecordingFetch('direct')
    const proxied = vi.fn(async () => new Response('proxied', { status: 200 }))

    const fetch = createSocksRoutedFetch({
      proxyUrl: 'socks5://user:pass@proxy.test:1080',
      hostnames: ['weebcentral.com'],
      baseFetch: direct,
      createProxiedFetch: () => proxied as unknown as typeof globalThis.fetch
    })

    const request = new Request('https://weebcentral.com/chapters/abc/images')
    const response = await fetch(request)
    expect(await response.text()).toBe('proxied')
    expect(proxied).toHaveBeenCalledTimes(1)
    expect(proxied).toHaveBeenCalledWith(
      'https://weebcentral.com/chapters/abc/images',
      expect.any(Object)
    )
  })
})

describe('resolveFetchFromEnv', () => {
  it('returns undefined when SOURCE_SOCKS_PROXY_URL is unset', () => {
    expect(resolveFetchFromEnv({})).toBeUndefined()
  })

  it('throws when HOST is set without credentials', () => {
    expect(() => resolveFetchFromEnv({
      SOURCE_SOCKS_PROXY_HOST: 'stockholm.se.socks.nordhold.net'
    })).toThrow(/incomplete/)
  })

  it('returns routed fetch when proxy URL is set on Node', () => {
    const fetch = resolveFetchFromEnv({
      SOURCE_SOCKS_PROXY_URL: 'socks5://user:pass@proxy.test:1080',
      SOURCE_SOCKS_PROXY_HOSTS: 'weebcentral.com'
    })
    expect(fetch).toBeTypeOf('function')
  })
})
