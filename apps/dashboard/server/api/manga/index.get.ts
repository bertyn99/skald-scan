import { manga } from '@skald-scan/shared'
import { eq, type SQL } from 'drizzle-orm'
import { createError, defineEventHandler, setResponseHeader, type H3Event } from 'h3'

import { listCatalogManga, searchCatalogManga, type CatalogListRow } from '../../queries/catalog'
import {
  catalogGenreFilter,
  parseCatalogCategory,
  parseCatalogGenre,
  parseCatalogListSort,
  type CatalogListSort
} from '../../utils/catalog-list'
import { catalogVisibilityFilters } from '../../utils/catalog-visibility'
import { isCatalogAdmin, useDrizzle, readEventQuery } from '../../utils/storage'
import { resolveResponseLanguage } from '../../utils/language'
import {
  buildCatalogListCacheKey,
  CATALOG_LIST_CACHE_TTL_SECONDS,
  CATALOG_POPULAR_TTL_SECONDS,
  getCachedCatalogList,
  getCatalogScoresGen,
  setCachedCatalogList,
  type CatalogAudience
} from '../../utils/nitro-cache'

const DEFAULT_LIMIT = 100
const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600'

export default defineEventHandler(async (event) => {
  const query = readEventQuery(event)
  const limit = parseIntegerQuery(query.limit, DEFAULT_LIMIT)
  const offset = parseIntegerQuery(query.offset, 0)
  const search = typeof query.q === 'string' ? query.q.trim() : ''
  const status = typeof query.status === 'string' ? query.status.trim() : ''
  const genre = parseCatalogGenre(query.genre)
  const category = parseCatalogCategory(query.category ?? query.genre)
  const sort = parseCatalogListSort(query.sort)
  const isAdmin = isCatalogAdmin(event)
  const audience: CatalogAudience = isAdmin ? 'admin' : 'reader'

  if (limit < 1 || limit > DEFAULT_LIMIT) {
    throw createError({ statusCode: 400, statusMessage: `limit must be between 1 and ${DEFAULT_LIMIT}` })
  }

  if (offset < 0) {
    throw createError({ statusCode: 400, statusMessage: 'offset must be 0 or greater' })
  }

  const db = useDrizzle(event)
  const { language: resolvedLang } = resolveResponseLanguage(event)

  const baseFilters: SQL[] = [
    ...catalogVisibilityFilters(isAdmin, sort === 'popular')
  ]
  if (status) {
    baseFilters.push(eq(manga.status, status))
  }
  const facetFilter = category || genre
  if (facetFilter) {
    baseFilters.push(catalogGenreFilter(facetFilter))
  }

  if (search) {
    const rows = await searchCatalogManga(db, resolvedLang, search, baseFilters, sort, limit, offset)
    const response = buildListResponse(event, resolvedLang, rows, limit, offset, sort, audience, category || genre)
    await applyCacheHeaders(event, resolvedLang, sort, audience, category || genre)
    return response
  }

  const cacheKey = buildCatalogListCacheKey(audience, resolvedLang, status, category || genre, sort, limit, offset)
  const cached = await getCachedCatalogList<ReturnType<typeof buildListResponse>>(cacheKey)
  if (cached) {
    await applyCacheHeaders(event, resolvedLang, sort, audience, category || genre)
    return cached
  }

  const rows = await listCatalogManga(db, resolvedLang, baseFilters, sort, limit, offset)

  const response = buildListResponse(event, resolvedLang, rows, limit, offset)
  const ttl = sort === 'popular' || sort === 'trending'
    ? CATALOG_POPULAR_TTL_SECONDS
    : CATALOG_LIST_CACHE_TTL_SECONDS
  await setCachedCatalogList(cacheKey, response, ttl)
  await applyCacheHeaders(event, resolvedLang, sort, audience, category || genre)
  return response
})

function buildListResponse(
  event: H3Event,
  lang: string,
  rows: CatalogListRow[],
  limit: number,
  offset: number,
  _sort: CatalogListSort = 'updated',
  _audience: CatalogAudience = 'reader',
  _category = ''
) {
  const total = rows.length > 0 ? Number(rows[0]?.total ?? 0) : 0

  return {
    manga: rows.map(({ total: _t, updatedAt, ...row }) => ({
      id: row.id,
      title: row.title,
      coverUrl: row.coverUrl ?? null,
      status: row.status,
      chapterCount: Number(row.chapterCount) || 0,
      updatedAt: updatedAt instanceof Date ? updatedAt.getTime() : Number(updatedAt ?? 0),
      resolvedLanguage: lang
    })),
    total,
    limit,
    offset,
    resolvedLanguage: lang
  }
}

function applyCacheHeaders(
  event: H3Event,
  lang: string,
  sort: CatalogListSort,
  audience: CatalogAudience,
  category: string
): Promise<void> {
  const scoresGenPromise = getCatalogScoresGen()
  return scoresGenPromise.then((scoresGen) => {
    setResponseHeader(
      event,
      'Cache-Control',
      audience === 'admin' ? 'private, no-store' : CACHE_CONTROL
    )
    setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
    setResponseHeader(event, 'ETag', `"list:v1:${audience}:${lang}:${sort}:${category}:${scoresGen}"`)
  })
}

const parseIntegerQuery = (value: unknown, fallback: number): number => {
  if (value === undefined) {
    return fallback
  }

  const normalized = Array.isArray(value) ? value[0] : value
  const parsed = Number.parseInt(String(normalized), 10)

  return Number.isFinite(parsed) ? parsed : fallback
}
