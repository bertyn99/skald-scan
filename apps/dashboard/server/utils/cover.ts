import { assertStatus, BROWSER_USER_AGENT, HttpClient, SKALD_USER_AGENT } from '@skald-scan/sources'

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

// --- SSRF protection: IP parsing and CIDR-aware blocklists ---

/**
 * Parse an IPv4 dotted-quad string to a uint32.
 * Returns null if the input is not a valid IPv4 address.
 */
function parseIPv4ToUint32(host: string): number | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) {
    return null
  }

  const a = Number(match[1])
  const b = Number(match[2])
  const c = Number(match[3])
  const d = Number(match[4])

  if (a > 255 || b > 255 || c > 255 || d > 255) {
    return null
  }

  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

/**
 * Parse an IPv6 address string (optionally bracketed) to a BigInt.
 * Handles :: compression and embedded IPv4 in the last 32 bits.
 * Returns null if the input is not a valid IPv6 address.
 */
function parseIPv6ToBigInt(rawAddr: string): bigint | null {
  let addr = rawAddr
  if (addr.startsWith('[') && addr.endsWith(']')) {
    addr = addr.slice(1, -1)
  }

  // Handle embedded IPv4 in the last segment (e.g. ::ffff:192.168.1.1)
  const lastColon = addr.lastIndexOf(':')
  if (lastColon !== -1 && addr.indexOf('.') > lastColon) {
    const ipv4Str = addr.slice(lastColon + 1)
    const ipv4 = parseIPv4ToUint32(ipv4Str)
    if (ipv4 === null) {
      return null
    }
    const hexHigh = ((ipv4 >>> 16) & 0xFFFF).toString(16)
    const hexLow = (ipv4 & 0xFFFF).toString(16)
    addr = addr.slice(0, lastColon + 1) + hexHigh + ':' + hexLow
  }

  // Split on :: to expand zero-compression
  const halves = addr.split('::')
  if (halves.length > 2) {
    return null
  }

  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(':') : []
    const right = halves[1] ? halves[1].split(':') : []
    const missing = 8 - left.length - right.length
    if (missing < 0) {
      return null
    }
    const middle = Array.from({ length: missing }, () => '0')
    return ipv6GroupsToBigInt([...left, ...middle, ...right])
  }

  const groups = addr.split(':')
  if (groups.length !== 8) {
    return null
  }
  return ipv6GroupsToBigInt(groups)
}

function ipv6GroupsToBigInt(groups: string[]): bigint | null {
  let result = 0n
  for (const g of groups) {
    const num = Number.parseInt(g, 16)
    if (!Number.isFinite(num) || num < 0 || num > 0xFFFF) {
      return null
    }
    result = (result << 16n) | BigInt(num)
  }
  return result
}

/** Blocked IPv4 ranges as [start, end] uint32 pairs (inclusive). */
const BLOCKED_IPV4_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 0x00FFFFFF], // 0.0.0.0/8 — "This network" / unspecified
  [0x0A000000, 0x0AFFFFFF], // 10.0.0.0/8 — Private (RFC1918)
  [0x64400000, 0x647FFFFF], // 100.64.0.0/10 — CGNAT
  [0x7F000000, 0x7FFFFFFF], // 127.0.0.0/8 — Loopback
  [0xA9FE0000, 0xA9FEFFFF], // 169.254.0.0/16 — Link-local + cloud metadata
  [0xAC100000, 0xAC1FFFFF], // 172.16.0.0/12 — Private (RFC1918)
  [0xC0A80000, 0xC0A8FFFF], // 192.168.0.0/16 — Private (RFC1918)
  [0xE0000000, 0xFFFFFFFF] // 224.0.0.0/3 — Multicast + Class E reserved
]

/** Blocked IPv6 ranges as [start, end] BigInt pairs (inclusive). */
const BLOCKED_IPV6_RANGES: ReadonlyArray<readonly [bigint, bigint]> = [
  // ::/96 — IPv4-compatible (covers ::, ::1, ::127.0.0.1, etc.)
  [0n, 0xFFFFFFFFn],
  // ::ffff:0:0/96 — IPv4-mapped
  [0x00000000000000000000FFFF00000000n, 0x00000000000000000000FFFFFFFFFFFFn],
  // 64:ff9b::/96 — NAT64
  [0x0064FF9B000000000000000000000000n, 0x0064FF9B00000000000000000000FFFFFFFFn],
  // fc00::/7 — Unique Local Addresses
  [0xFC000000000000000000000000000000n, 0xFDFFFFFFFFFFFFFFFFFFFFFFFFFFFFn],
  // fe80::/10 — Link-local
  [0xFE800000000000000000000000000000n, 0xFEBFFFFFFFFFFFFFFFFFFFFFFFFFFFFFn]
]

function isBlockedIpv4(ip: number): boolean {
  for (const [start, end] of BLOCKED_IPV4_RANGES) {
    if (ip >= start && ip <= end) {
      return true
    }
  }
  return false
}

function isBlockedIpv6(ip: bigint): boolean {
  for (const [start, end] of BLOCKED_IPV6_RANGES) {
    if (ip >= start && ip <= end) {
      return true
    }
  }
  return false
}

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

    // Block internal hostname suffixes
    if (host.endsWith('.local') || host.endsWith('.internal')) {
      return false
    }

    // Block bare "localhost"
    if (host === 'localhost') {
      return false
    }

    // Block known cloud metadata endpoints (defense-in-depth; the IP blocklist
    // already catches 169.254.169.254, but DNS names like 'metadata.google.internal'
    // could resolve to that IP at fetch time on non-Workers runtimes).
    if (host === 'metadata.google.internal' || host === 'metadata.azure.com') {
      return false
    }
    if (host.startsWith('metadata.') || host.endsWith('.metadata')) {
      return false
    }

    // Block Cloudflare-internal hostnames that could allow cover-proxy SSRF
    // to reach account-internal R2 or Workers on the same Cloudflare account.
    if (host.endsWith('.r2.dev') || host.endsWith('.cloudflarestorage.com')) {
      return false
    }

    // Check IPv4 literal (URL parser normalizes decimal/octal/hex encodings
    // to dotted-decimal, but we parse defensively)
    const ipv4 = parseIPv4ToUint32(host)
    if (ipv4 !== null) {
      return !isBlockedIpv4(ipv4)
    }

    // Check IPv6 literal (hostname may include brackets from WHATWG URL)
    if (host.includes(':')) {
      const ipv6 = parseIPv6ToBigInt(host)
      if (ipv6 !== null) {
        return !isBlockedIpv6(ipv6)
      }
    }

    // Regular DNS hostname — allow (Workers cannot do DNS lookups)
    return true
  } catch {
    return false
  }
}

/** Alias — same SSRF policy for covers and chapter page URLs. */
export const isAllowedExternalMediaUrl = isAllowedExternalCoverUrl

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

  // Internal canonical API paths (e.g. /api/manga/{id}/cover) are safe
  if (trimmed.startsWith('/')) {
    return trimmed
  }

  // External URLs must pass SSRF blocklist
  if (!isAllowedExternalCoverUrl(trimmed)) {
    throw new Error('Cover URL points to a blocked or internal host')
  }

  return trimmed
}

const SOURCE_PAGE_HTTP = new HttpClient({
  timeoutMs: 30_000,
  retry: 3,
})

const SCRAPER_CDN_HOST_FRAGMENTS = [
  'mangahere',
  'mangakakalot',
  'manganato',
  'chapmanganato',
  'mangareader',
  'weebcentral',
  'asuracomic',
  'asurascans',
  'flamecomics',
  'readdetectiveconan',
  'mangapill',
] as const

function usesBrowserUserAgent(hostname: string): boolean {
  return SCRAPER_CDN_HOST_FRAGMENTS.some(fragment => hostname.includes(fragment))
}

/**
 * Download one chapter page image from an upstream CDN with retries and provider headers.
 *
 * @param beforeAssert Optional hook (e.g. HTTP 429 → set source cooldown + QueueRetryAfterError)
 *   called with the raw response status/headers before non-2xx assertion.
 */
export async function fetchSourcePageImage(
  url: string,
  options?: {
    beforeAssert?: (status: number, headers: Headers) => Promise<void>
  }
): Promise<{
  buffer: ArrayBuffer
  contentType: string
}> {
  if (!isAllowedExternalMediaUrl(url)) {
    throw new Error(`Blocked source page URL (SSRF policy): ${url}`)
  }

  const headers = coverFetchHeaders(url)
  const response = await SOURCE_PAGE_HTTP.get(url, {
    headers,
    responseType: 'arrayBuffer',
  })
  await options?.beforeAssert?.(response.status, response.headers)
  assertStatus(response.status, 'Source page', url)

  const rawType = response.headers.get('content-type') ?? 'application/octet-stream'
  const contentType = rawType.split(';')[0]?.trim().toLowerCase() || 'application/octet-stream'

  return {
    buffer: response._data as ArrayBuffer,
    contentType,
  }
}

export function coverFetchHeaders(coverUrl: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'image/*,*/*;q=0.8',
    'User-Agent': SKALD_USER_AGENT,
  }

  try {
    const parsed = new URL(coverUrl)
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
    } else if (host.includes('weebcentral')) {
      headers.Referer = 'https://weebcentral.com/'
    } else if (host.includes('readdetectiveconan') || coverUrl.includes('/file/mangap/')) {
      // MangaPill chapter images are served from a third-party CDN that hotlink-blocks
      // without the MangaPill site referer.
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

export const EXTERNAL_COVER_PREVIEW_CACHE_CONTROL
  = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'

export const EXTERNAL_COVER_LIBRARY_PROXY_CACHE_CONTROL
  = 'public, max-age=3600, stale-while-revalidate=86400'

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
    'ETag': coverUrlWeakEtag(coverUrl)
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
      cacheControl: 'public, max-age=31536000, immutable'
    }
  })

  return true
}
