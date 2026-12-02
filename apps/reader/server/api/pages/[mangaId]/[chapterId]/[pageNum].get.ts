import { useRuntimeConfig } from 'nitropack/runtime'
import { pageUrl } from '@skald-scan/shared'
import {
  createError,
  defineEventHandler,
  getQuery,
  getRouterParam,
  proxyRequest
} from 'h3'

/**
 * Reader page images: always proxy to the dashboard media CDN.
 * Transform work (jSquash) lives only on the dashboard; this route only
 * forwards IPX-style query params (`w`, `q`, `f`, `fit`).
 */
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

  const config = useRuntimeConfig()
  const dashboardUrl = config.public.dashboardUrl as string
  const query = getQuery(event)

  const searchParams = new URLSearchParams()
  for (const key of ['w', 'q', 'f', 'fit'] as const) {
    const value = query[key]
    if (value == null) continue
    searchParams.set(key, Array.isArray(value) ? String(value[0]) : String(value))
  }
  const qs = searchParams.toString()
  const path = pageUrl({
    mangaId,
    chapterId,
    page: pageNumber,
    via: 'dashboard'
  })
  const target = `${dashboardUrl}${path}${qs ? `?${qs}` : ''}`

  return proxyRequest(event, target)
})
