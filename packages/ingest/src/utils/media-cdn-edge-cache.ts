import {
  MEDIA_ALLOWED_QUALITIES,
  MEDIA_ALLOWED_WIDTHS
} from './image-optimization.ts'

type WorkersCacheStorage = {
  default?: {
    match: (request: Request) => Promise<Response | undefined>
    put: (request: Request, response: Response) => Promise<void>
    delete: (request: Request) => Promise<boolean>
  }
}

type EdgeCache = NonNullable<WorkersCacheStorage['default']>

function workerCaches(): WorkersCacheStorage | undefined {
  return (globalThis as typeof globalThis & { caches?: WorkersCacheStorage }).caches
}

export function isMediaEdgeCacheAvailable(): boolean {
  return typeof workerCaches()?.default?.match === 'function'
}

const getDefaultCache = (): EdgeCache | null => {
  if (!isMediaEdgeCacheAvailable()) {
    return null
  }
  return workerCaches()?.default ?? null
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
  await Promise.all(requests.map(request => purgeMediaEdgeCache(request)))
}
