import { SKALD_USER_AGENT } from '@skald-scan/sources'

import { buildCoverR2Key, type StorageBucketBinding } from './storage'

export const canonicalCoverApiPath = (mangaId: string): string =>
  `/api/manga/${mangaId}/cover`

export const isExternalCoverUrl = (coverUrl: string): boolean =>
  coverUrl.startsWith('http://') || coverUrl.startsWith('https://')

/** Normalize protocol-relative and trim srcset descriptors to an absolute URL. */
export function normalizeExternalCoverUrl(coverUrl: string): string | null {
  const trimmed = coverUrl.trim()
  if (!trimmed) {
    return null
  }

  const firstToken = trimmed.split(/\s+/)[0] ?? ''
  if (!firstToken) {
    return null
  }

  if (firstToken.startsWith('//')) {
    return `https:${firstToken}`
  }

  if (isExternalCoverUrl(firstToken)) {
    return firstToken
  }

  return null
}

const BLOCKED_COVER_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0'
])

export function isAllowedExternalCoverUrl(coverUrl: string): boolean {
  const normalized = normalizeExternalCoverUrl(coverUrl)
  if (!normalized) {
    return false
  }

  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false
    }

    const host = parsed.hostname.toLowerCase()
    if (BLOCKED_COVER_HOSTS.has(host)) {
      return false
    }

    if (host.endsWith('.local') || host.endsWith('.internal')) {
      return false
    }

    return true
  } catch {
    return false
  }
}

export function coverFetchHeaders(coverUrl: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': SKALD_USER_AGENT,
    Accept: 'image/*,*/*;q=0.8'
  }

  try {
    const parsed = new URL(coverUrl)
    const host = parsed.hostname

    if (host.includes('mangahere')) {
      headers.Referer = 'https://www.mangahere.cc/'
      headers.Cookie = 'isAdult=1'
    } else if (host.includes('mangakakalot') || host.includes('manganato') || host.includes('chapmanganato')) {
      headers.Referer = 'https://mangakakalot.com/'
    } else if (host.includes('mangareader')) {
      headers.Referer = 'https://mangareader.to/'
    } else if (host.includes('weebcentral')) {
      headers.Referer = 'https://weebcentral.com/'
    } else {
      headers.Referer = `${parsed.origin}/`
    }
  } catch {
    // Leave without Referer when the URL cannot be parsed.
  }

  return headers
}

export const EXTERNAL_COVER_PREVIEW_CACHE_CONTROL =
  'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'

export const EXTERNAL_COVER_LIBRARY_PROXY_CACHE_CONTROL =
  'public, max-age=3600, stale-while-revalidate=86400'

export const EXTERNAL_COVER_NEGATIVE_CACHE_CONTROL = 'public, max-age=300'

export type ExternalCoverFetchPurpose = 'preview' | 'library'

const EXTERNAL_COVER_EDGE_CACHE_TTL: Record<ExternalCoverFetchPurpose, number> = {
  preview: 86400,
  library: 3600
}

type CloudflareFetchInit = RequestInit & {
  cf?: {
    cacheEverything?: boolean
    cacheTtl?: number
    cacheTtlByStatus?: Record<string, number>
  }
}

export function buildExternalCoverFetchInit(
  coverUrl: string,
  purpose: ExternalCoverFetchPurpose = 'library'
): CloudflareFetchInit {
  const successTtl = EXTERNAL_COVER_EDGE_CACHE_TTL[purpose]

  return {
    headers: coverFetchHeaders(coverUrl),
    cf: {
      cacheEverything: true,
      cacheTtl: successTtl,
      cacheTtlByStatus: {
        '200-299': successTtl,
        '403': 300,
        '404': 300,
        '500-599': 0
      }
    }
  }
}

export function coverUrlWeakEtag(coverUrl: string): string {
  let hash = 0
  for (let i = 0; i < coverUrl.length; i++) {
    hash = ((hash << 5) - hash) + coverUrl.charCodeAt(i)
    hash |= 0
  }
  return `W/"${(hash >>> 0).toString(16)}"`
}

export function externalCoverResponseHeaders(
  contentType: string,
  coverUrl: string,
  purpose: ExternalCoverFetchPurpose
): Record<string, string> {
  return {
    'Content-Type': contentType,
    'Cache-Control': purpose === 'preview'
      ? EXTERNAL_COVER_PREVIEW_CACHE_CONTROL
      : EXTERNAL_COVER_LIBRARY_PROXY_CACHE_CONTROL,
    ETag: coverUrlWeakEtag(coverUrl)
  }
}

export function externalCoverNegativeResponseHeaders(): Record<string, string> {
  return {
    'Cache-Control': EXTERNAL_COVER_NEGATIVE_CACHE_CONTROL
  }
}

export async function fetchExternalCover(
  coverUrl: string,
  purpose: ExternalCoverFetchPurpose = 'library'
): Promise<Response> {
  return fetch(coverUrl, buildExternalCoverFetchInit(coverUrl, purpose))
}

export async function mirrorCoverToR2(
  storage: StorageBucketBinding,
  mangaId: string,
  coverUrl: string
): Promise<boolean> {
  if (!isExternalCoverUrl(coverUrl)) {
    return false
  }

  const response = await fetchExternalCover(coverUrl)
  if (!response.ok) {
    return false
  }

  const body = await response.arrayBuffer()
  if (body.byteLength === 0) {
    return false
  }

  const contentType = response.headers.get('content-type') ?? 'image/jpeg'
  await storage.put(buildCoverR2Key(mangaId), body, {
    httpMetadata: {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable'
    }
  })

  return true
}
