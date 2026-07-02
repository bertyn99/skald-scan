import { SKALD_USER_AGENT } from '@skald-scan/sources'

import { buildCoverR2Key, type StorageBucketBinding } from './storage'

export const canonicalCoverApiPath = (mangaId: string): string =>
  `/api/manga/${mangaId}/cover`

export const isExternalCoverUrl = (coverUrl: string): boolean =>
  coverUrl.startsWith('http://') || coverUrl.startsWith('https://')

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

export async function fetchExternalCover(coverUrl: string): Promise<Response> {
  return fetch(coverUrl, { headers: coverFetchHeaders(coverUrl) })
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
