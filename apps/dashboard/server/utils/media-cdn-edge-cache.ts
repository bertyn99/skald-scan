import { getMethod, getRequestHeader, getRequestIP, getRequestURL, type H3Event } from 'h3'

import {
  MEDIA_ALLOWED_QUALITIES,
  MEDIA_ALLOWED_WIDTHS,
  parseMediaCdnQuery,
  type MediaCdnQuery
} from './image-optimization'

const EDGE_CACHE_HEADER = 'X-Skald-Edge-Cache'

type WorkersCacheStorage = {
  default?: {
    match: (request: Request) => Promise<Response | undefined>
    put: (request: Request, response: Response) => Promise<void>
    delete: (request: Request) => Promise<boolean>
  }
}

type EdgeCache = NonNullable<WorkersCacheStorage['default']>

export function isMediaEdgeCacheAvailable(): boolean {
  const workerCaches = caches as unknown as WorkersCacheStorage
  return typeof caches !== 'undefined' && typeof workerCaches.default?.match === 'function'
}

const getDefaultCache = (): EdgeCache | null => {
  if (!isMediaEdgeCacheAvailable()) {
    return null
  }
  return (caches as unknown as WorkersCacheStorage).default ?? null
}

/**
 * Cache key: canonical public URL (path + allowlisted query only). GET only.
 * Auth headers are not part of the URL — public catalog images are identical for all clients.
 */
export function buildMediaEdgeCacheRequest(event: H3Event): Request | null {
  try {
    if (getMethod(event) !== 'GET') {
      return null
    }
    const url = getRequestURL(event)
    const query: MediaCdnQuery = {
      w: url.searchParams.get('w') ?? undefined,
      q: url.searchParams.get('q') ?? undefined,
      f: url.searchParams.get('f') ?? undefined,
      fit: url.searchParams.get('fit') ?? undefined,
    }
    // Invalid transform params must not be edge-cached (handler returns 400).
    parseMediaCdnQuery(query)

    const canonical = new URL(url.pathname, url.origin)
    for (const key of ['w', 'q', 'f', 'fit'] as const) {
      const value = url.searchParams.get(key)
      if (value) {
        canonical.searchParams.set(key, value)
      }
    }
    return new Request(canonical.toString(), { method: 'GET' })
  } catch {
    return null
  }
}

export async function matchMediaEdgeCache(request: Request): Promise<Response | undefined> {
  const cache = getDefaultCache()
  if (!cache) {
    return undefined
  }

  const hit = await cache.match(request)
  if (!hit || hit.status !== 200) {
    return undefined
  }

  return hit
}

const isCacheableMediaResponse = (response: Response): boolean => {
  if (response.status !== 200) {
    return false
  }
  const cacheControl = response.headers.get('Cache-Control') ?? ''
  return cacheControl.includes('public') && cacheControl.includes('immutable')
}

export function getMediaCdnPublicOrigin(env?: { BETTER_AUTH_URL?: string }): string {
  const raw = env?.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000'
  return raw.replace(/\/+$/, '')
}

/** Query combinations that may have been edge-cached for a chapter page. */
export function listMediaTransformEdgeCacheQueries(): URLSearchParams[] {
  const seen = new Set<string>()
  const out: URLSearchParams[] = []
  const push = (params: URLSearchParams) => {
    const key = params.toString()
    if (!key || seen.has(key)) {
      return
    }
    seen.add(key)
    out.push(params)
  }

  for (const w of MEDIA_ALLOWED_WIDTHS) {
    push(new URLSearchParams({ w: String(w) }))
    for (const q of MEDIA_ALLOWED_QUALITIES) {
      push(new URLSearchParams({ w: String(w), q: String(q) }))
    }
    push(new URLSearchParams({ w: String(w), f: 'webp', fit: 'scale-down' }))
    push(new URLSearchParams({ w: String(w), q: '80', f: 'webp', fit: 'scale-down' }))
  }

  return out
}

export function buildChapterPageEdgeCacheRequests(
  origin: string,
  mangaId: string,
  chapterId: string,
  pageNumber: number
): Request[] {
  const pathname = `/api/manga/${mangaId}/chapters/${chapterId}/pages/${pageNumber}`
  const base = new URL(origin)

  return listMediaTransformEdgeCacheQueries().map((params) => {
    const url = new URL(pathname, base)
    params.forEach((value, key) => {
      url.searchParams.set(key, value)
    })
    return new Request(url.toString(), { method: 'GET' })
  })
}

export async function purgeMediaEdgeCache(request: Request): Promise<boolean> {
  const cache = getDefaultCache()
  if (!cache) {
    return false
  }
  return cache.delete(request)
}

/** Best-effort PoP purge after R2 page bytes change (re-sync / re-download). */
export async function purgeChapterPageMediaEdgeCache(
  origin: string,
  mangaId: string,
  chapterId: string,
  pageNumber: number
): Promise<void> {
  const requests = buildChapterPageEdgeCacheRequests(origin, mangaId, chapterId, pageNumber)
  await Promise.all(requests.map((request) => purgeMediaEdgeCache(request)))
}

export async function putMediaEdgeCache(request: Request, response: Response): Promise<void> {
  const cache = getDefaultCache()
  if (!cache || !isCacheableMediaResponse(response)) {
    return
  }

  await cache.put(request, response.clone())
}

function withEdgeCacheAnnotation(response: Response, status: 'HIT' | 'MISS'): Response {
  const headers = new Headers(response.headers)
  headers.set(EDGE_CACHE_HEADER, status)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export type MediaEdgeCacheOptions = {
  /** When false, skip Cache API (e.g. admin storage preview). Default true. */
  enabled?: boolean
  /** Test hook: bypass H3 URL building. */
  cacheRequest?: Request | null
}

/**
 * Workers Cache API (`caches.default`) wrapper for public media GET responses.
 * Runs before R2 / jSquash; stores successful immutable image responses per PoP.
 */
export async function withMediaEdgeCache(
  event: H3Event,
  load: () => Promise<Response | null>,
  options: MediaEdgeCacheOptions = {}
): Promise<Response | null> {
  const enabled = options.enabled !== false
  const cacheRequest = enabled
    ? (options.cacheRequest !== undefined ? options.cacheRequest : buildMediaEdgeCacheRequest(event))
    : null

  if (cacheRequest) {
    const hit = await matchMediaEdgeCache(cacheRequest)
    if (hit) {
      return withEdgeCacheAnnotation(hit, 'HIT')
    }
  }

  const response = await load()
  if (!response) {
    return null
  }

  if (cacheRequest && isCacheableMediaResponse(response)) {
    await putMediaEdgeCache(cacheRequest, response)
    return withEdgeCacheAnnotation(response, 'MISS')
  }

  return response
}
