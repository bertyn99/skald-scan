import { buildPageR2Key, buildVariantR2Key } from '@skald-scan/shared'
import {
  createError,
  defineEventHandler,
  getQuery,
  getRouterParam,
  proxyRequest,
  type H3Event,
} from 'h3'

type ReaderPageObject = {
  body?: ReadableStream<Uint8Array>
  httpEtag?: string
  httpMetadata?: { contentType?: string }
}

type ReaderStorageBinding = {
  get: (key: string) => Promise<ReaderPageObject | null>
}

function getReaderStorage(event: H3Event): ReaderStorageBinding {
  const env = (event.context as {
    cloudflare?: { env?: { STORAGE?: ReaderStorageBinding } }
  }).cloudflare?.env

  if (!env?.STORAGE) {
    throw createError({ statusCode: 500, statusMessage: 'STORAGE binding is required' })
  }

  return env.STORAGE
}

export default defineEventHandler(async (event) => {
  const mangaId = getRouterParam(event, 'mangaId')
  const chapterId = getRouterParam(event, 'chapterId')
  const pageNum = getRouterParam(event, 'pageNum')

  if (!mangaId || !chapterId || !pageNum) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId, chapterId, and pageNum are required' })
  }

  const pageNumber = Number.parseInt(pageNum, 10)
  if (!Number.isFinite(pageNumber) || pageNumber < 1) {
    throw createError({ statusCode: 400, statusMessage: 'pageNum must be a positive number' })
  }

  const query = getQuery(event)
  const width = typeof query.w === 'string' ? Number.parseInt(query.w, 10) : Number.NaN
  const baseKey = buildPageR2Key(mangaId, chapterId, pageNumber)
  const objectKey = Number.isFinite(width) && width > 0
    ? buildVariantR2Key(baseKey, width)
    : baseKey

  const storage = getReaderStorage(event)
  const object = await storage.get(objectKey)
  if (object?.body) {
    return new Response(object.body, {
      status: 200,
      headers: {
        'Content-Type': object.httpMetadata?.contentType || 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
        ...(object.httpEtag ? { ETag: object.httpEtag } : {}),
      },
    })
  }

  const config = useRuntimeConfig()
  const dashboardUrl = config.public.dashboardUrl as string
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value == null) {
      continue
    }
    searchParams.set(key, Array.isArray(value) ? String(value[0]) : String(value))
  }
  const qs = searchParams.toString()
  const target = `${dashboardUrl}/api/manga/${mangaId}/chapters/${chapterId}/pages/${pageNumber}${qs ? `?${qs}` : ''}`

  return proxyRequest(event, target)
})
