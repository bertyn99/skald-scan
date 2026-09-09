import { BROWSER_USER_AGENT, SKALD_USER_AGENT } from './http'
import { hostnameUsesSocksProxy, DEFAULT_SOCKS_PROXY_HOSTS } from './socks-hosts'

const SCRAPER_CDN_HOST_FRAGMENTS = [
  'mangahere',
  'mangakakalot',
  'manganato',
  'chapmanganato',
  'mangareader',
  'asuracomic',
  'asurascans',
  'readdetectiveconan',
  'mangapill'
] as const

function usesBrowserUserAgent(hostname: string): boolean {
  return hostnameUsesSocksProxy(hostname, DEFAULT_SOCKS_PROXY_HOSTS)
    || SCRAPER_CDN_HOST_FRAGMENTS.some(fragment => hostname.includes(fragment))
}

/** Origin Referer / UA headers for cover and Page image fetches. */
export function assetHeaders(url: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'image/*,*/*;q=0.8',
    'User-Agent': SKALD_USER_AGENT
  }

  try {
    const parsed = new URL(url)
    const host = parsed.hostname

    if (usesBrowserUserAgent(host)) {
      headers['User-Agent'] = BROWSER_USER_AGENT
    }

    if (host.includes('mangahere')) {
      headers.Referer = 'https://www.mangahere.cc/'
      headers.Cookie = 'isAdult=1'
    } else if (host.includes('mangakakalot') || host.includes('manganato') || host.includes('chapmanganato')) {
      headers.Referer = 'https://mangakakalot.com/'
    } else if (host.includes('mangareader')) {
      headers.Referer = 'https://mangareader.to/'
    } else if (hostnameUsesSocksProxy(host, ['weebcentral.com', 'lastation.us'])) {
      headers.Referer = 'https://weebcentral.com/'
    } else if (host.includes('readdetectiveconan') || url.includes('/file/mangap/')) {
      headers.Referer = 'https://mangapill.com/'
    } else if (host.includes('mangapill')) {
      headers.Referer = 'https://mangapill.com/'
    } else {
      headers.Referer = `${parsed.origin}/`
    }
  } catch {
    // Leave without Referer when the URL cannot be parsed.
  }

  return headers
}
