import { coverPath } from '@skald-scan/shared'
import { assetHeaders, resolveIngestSourceHopFetch } from '@skald-scan/sources'

import { mediaCachePolicy } from './media-cache-policy.ts'
import {
  isAllowedExternalCoverUrl,
  isAllowedExternalMediaUrl
} from './media-ssrf.ts'
import { getSources } from './sources.ts'
import { buildCoverR2Key, type StorageBucketBinding } from './storage.ts'

export const canonicalCoverApiPath = coverPath

/**
 * Validates a cover URL value for write operations (create/update).
 * Returns the sanitized URL string, or null for empty/internal values.
 * Throws on URLs that point to blocked or internal hosts.
 */
export function validateCoverUrlForWrite(coverUrl: string | null | undefined): string | null {
  if (!coverUrl) {
    return null
  }

  const trimmed = coverUrl.trim()
  if (!trimmed) {
    return null
  }

  if (trimmed.startsWith('/')) {
    return trimmed
  }

  if (!isAllowedExternalCoverUrl(trimmed)) {
    throw new Error('Cover URL points to a blocked or internal host')
  }

  return trimmed
}

/**
 * Download one chapter page image from an upstream CDN with retries and provider headers.
 *
 * SSRF stays in `media-ssrf`. HTTP + Referer/UA live on `getSources().fetchAsset`.
 *
 * @param beforeAssert Optional hook (e.g. HTTP 429 → set source cooldown + QueueRetryAfterError)
 *   called with the raw response status/headers before non-2xx assertion.
 */
export async function fetchSourcePageImage(
  url: string,
  options?: {
    beforeAssert?: (status: number, headers: Headers) => Promise<void>
    sourceId?: string
  }
): Promise<{
  buffer: ArrayBuffer
  contentType: string
}> {
  if (!isAllowedExternalMediaUrl(url)) {
    throw new Error(`Blocked source page URL (SSRF policy): ${url}`)
  }

  const asset = await getSources().fetchAsset(url, {
    onResponse: options?.beforeAssert,
    sourceId: options?.sourceId
  })

  return {
    buffer: asset.bytes,
    contentType: asset.contentType
  }
}

export function coverFetchHeaders(coverUrl: string, sourceId?: string): Record<string, string> {
  return assetHeaders(coverUrl, { sourceId })
}

export const EXTERNAL_COVER_PREVIEW_CACHE_CONTROL
  = mediaCachePolicy('external-preview').cacheControl

export const EXTERNAL_COVER_LIBRARY_PROXY_CACHE_CONTROL
  = mediaCachePolicy('external-library').cacheControl

export const EXTERNAL_COVER_NEGATIVE_CACHE_CONTROL
  = mediaCachePolicy('external-negative').cacheControl

export type ExternalCoverFetchPurpose = 'preview' | 'library'

type CloudflareFetchInit = RequestInit & {
  cf?: {
    cacheEverything?: boolean
    cacheTtl?: number
    cacheTtlByStatus?: Record<string, number>
  }
}

function cacheKindForPurpose(purpose: ExternalCoverFetchPurpose) {
  switch (purpose) {
    case 'preview':
      return 'external-preview' as const
    case 'library':
      return 'external-library' as const
    default: {
      const _exhaustive: never = purpose
      throw new Error(`Unhandled cover fetch purpose: ${String(_exhaustive)}`)
    }
  }
}

export function buildExternalCoverFetchInit(
  coverUrl: string,
  purpose: ExternalCoverFetchPurpose = 'library'
): CloudflareFetchInit {
  const policy = mediaCachePolicy(cacheKindForPurpose(purpose))

  return {
    headers: coverFetchHeaders(coverUrl),
    cf: policy.cf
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
    'Cache-Control': mediaCachePolicy(cacheKindForPurpose(purpose)).cacheControl,
    'ETag': coverUrlWeakEtag(coverUrl)
  }
}

export function externalCoverNegativeResponseHeaders(): Record<string, string> {
  return {
    'Cache-Control': mediaCachePolicy('external-negative').cacheControl
  }
}

export async function fetchExternalCover(
  coverUrl: string,
  purpose: ExternalCoverFetchPurpose = 'library'
): Promise<Response> {
  const fetchFn = resolveIngestSourceHopFetch() ?? globalThis.fetch
  return fetchFn(coverUrl, buildExternalCoverFetchInit(coverUrl, purpose))
}

export async function mirrorCoverToR2(
  storage: StorageBucketBinding,
  mangaId: string,
  coverUrl: string
): Promise<boolean> {
  if (!isAllowedExternalCoverUrl(coverUrl)) {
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
      cacheControl: mediaCachePolicy('immutable-variant').cacheControl
    }
  })

  return true
}
