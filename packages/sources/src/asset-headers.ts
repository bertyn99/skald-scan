import { BROWSER_USER_AGENT, SKALD_USER_AGENT } from './http'
import {
  hostnameUsesSocksProxy,
  DEFAULT_SOCKS_PROXY_HOSTS,
  WEEBCENTRAL_PAGE_CDN_HOSTS
} from './socks-hosts'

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

/** ComicK HTML origin. Page CDNs on comicknew.pictures hotlink-check this Referer. */
const COMICK_ASSET_REFERER = 'https://comick.art/'
const COMICK_CDN_HOSTS = ['comicknew.pictures'] as const

export type AssetHeadersOptions = {
  sourceId?: string
}

function usesBrowserUserAgent(hostname: string): boolean {
  return hostnameUsesSocksProxy(hostname, DEFAULT_SOCKS_PROXY_HOSTS)
    || SCRAPER_CDN_HOST_FRAGMENTS.some(fragment => hostname.includes(fragment))
}

/**
 * WeebCentral page CDNs expect the chapter directory as Referer, e.g.
 * `…/manga/Eleceed/0001-003.png` → `https://official.lowee.us/manga/Eleceed/0001`.
 */
function weebCentralPageCdnReferer(url: URL): string {
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'manga' || parts.length < 3) {
    return 'https://weebcentral.com/'
  }
  const pageFile = parts[2]
  const chapter = pageFile.replace(/-\d+\.\w+$/i, '')
  if (chapter && chapter !== pageFile) {
    return `${url.origin}/manga/${parts[1]}/${chapter}`
  }
  return 'https://weebcentral.com/'
}

function isComickCdnHost(hostname: string): boolean {
  return hostnameUsesSocksProxy(hostname, COMICK_CDN_HOSTS)
}

/**
 * ComicK listed pages/covers share WeebCentral's comicknew.pictures CDN but
 * require `comick.art` as Referer. Covers (`/covers/`) are ComicK-only.
 */
function shouldUseComickReferer(hostname: string, url: URL, sourceId?: string): boolean {
  if (!isComickCdnHost(hostname)) {
    return false
  }
  return sourceId === 'comick' || url.pathname.includes('/covers/')
}

/** Origin Referer / UA headers for cover and Page image fetches. */
export function assetHeaders(url: string, options?: AssetHeadersOptions): Record<string, string> {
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
    } else if (shouldUseComickReferer(host, parsed, options?.sourceId)) {
      headers.Referer = COMICK_ASSET_REFERER
    } else if (hostnameUsesSocksProxy(host, ['weebcentral.com', ...WEEBCENTRAL_PAGE_CDN_HOSTS])) {
      headers.Referer = hostnameUsesSocksProxy(host, WEEBCENTRAL_PAGE_CDN_HOSTS)
        ? weebCentralPageCdnReferer(parsed)
        : 'https://weebcentral.com/'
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
