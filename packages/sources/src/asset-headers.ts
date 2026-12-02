import { BROWSER_USER_AGENT, SKALD_USER_AGENT } from './http'
import {
  hostnameUsesSocksProxy,
  DEFAULT_SOCKS_PROXY_HOSTS,
  WEEBCENTRAL_PAGE_CDN_HOSTS
} from './socks-hosts'

const SCRAPER_CDN_DOMAINS = [
  'mangahere.cc',
  'mangahere.com',
  'mangahere.onl',
  'fmcdn.mfcdn.net',
  'zjcdn.mangahere.org',
  'mangakakalot.com',
  'manganato.com',
  'chapmanganato.com',
  'chapmanganato.to',
  'mkklcdnv6temp.com',
  'mkklcdnv6tempv2.com',
  'mangareader.to',
  'asuracomic.net',
  'asurascans.com',
  'readdetectiveconan.com',
  'mangapill.com'
] as const

/** ComicK HTML origin. Page CDNs on comicknew.pictures hotlink-check this Referer. */
const COMICK_ASSET_REFERER = 'https://comick.art/'
const COMICK_CDN_HOSTS = ['comicknew.pictures'] as const

export type AssetHeadersOptions = {
  sourceId?: string
}

function usesBrowserUserAgent(hostname: string): boolean {
  return hostnameUsesSocksProxy(hostname, DEFAULT_SOCKS_PROXY_HOSTS)
    || hostMatchesDomain(hostname, SCRAPER_CDN_DOMAINS)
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
  if (!pageFile) {
    return 'https://weebcentral.com/'
  }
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

function hostMatchesDomain(hostname: string, domains: readonly string[]): boolean {
  const lower = hostname.toLowerCase().replace(/\.+$/, '')
  return domains.some(domain => lower === domain || lower.endsWith(`.${domain}`))
}

const MANGAHERE_HOSTS = ['mangahere.cc', 'mangahere.com', 'mangahere.onl', 'fmcdn.mfcdn.net', 'zjcdn.mangahere.org'] as const
const MANGAKAKALOT_HOSTS = ['mangakakalot.com', 'manganato.com', 'chapmanganato.com', 'chapmanganato.to', 'mkklcdnv6temp.com', 'mkklcdnv6tempv2.com'] as const
const MANGAREADER_HOSTS = ['mangareader.to'] as const
const MANGAPILL_HOSTS = ['mangapill.com', 'readdetectiveconan.com'] as const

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

    if (hostMatchesDomain(host, MANGAHERE_HOSTS)) {
      headers.Referer = 'https://www.mangahere.cc/'
      headers.Cookie = 'isAdult=1'
    } else if (hostMatchesDomain(host, MANGAKAKALOT_HOSTS)) {
      headers.Referer = 'https://mangakakalot.com/'
    } else if (hostMatchesDomain(host, MANGAREADER_HOSTS)) {
      headers.Referer = 'https://mangareader.to/'
    } else if (shouldUseComickReferer(host, parsed, options?.sourceId)) {
      headers.Referer = COMICK_ASSET_REFERER
    } else if (hostnameUsesSocksProxy(host, ['weebcentral.com', ...WEEBCENTRAL_PAGE_CDN_HOSTS])) {
      headers.Referer = hostnameUsesSocksProxy(host, WEEBCENTRAL_PAGE_CDN_HOSTS)
        ? weebCentralPageCdnReferer(parsed)
        : 'https://weebcentral.com/'
    } else if (hostMatchesDomain(host, MANGAPILL_HOSTS) || url.includes('/file/mangap/')) {
      headers.Referer = 'https://mangapill.com/'
    } else {
      headers.Referer = `${parsed.origin}/`
    }
  } catch {
    // Leave without Referer when the URL cannot be parsed.
  }

  return headers
}
