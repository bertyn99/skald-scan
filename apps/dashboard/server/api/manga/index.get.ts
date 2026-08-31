import { defineEventHandler, setResponseHeader, type H3Event } from 'h3'

import { listCatalogManga, searchCatalogManga, type CatalogListRow } from '../../queries/catalog'
import {
  parseCatalogCategory,
  parseCatalogGenre,
  parseCatalogListSort,
  type CatalogListSort
} from '../../utils/catalog-list'
import { isCatalogAdmin, useDrizzle, getValidatedQuery } from '../../utils/storage'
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

import { catalogListQuerySchema } from '../../schemas/query'

const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600'

export default defineEventHandler(async (event) => {
  const query = await getValidatedQuery(event, catalogListQuerySchema)
  const limit = query.limit
  const offset = query.offset
  const search = query.q ?? ''
  const status = query.status ?? ''
  const genre = parseCatalogGenre(query.genre)
  const category = parseCatalogCategory(query.category ?? query.genre)
  const sort = parseCatalogListSort(query.sort)
  const isAdmin = isCatalogAdmin(event)
  const audience: CatalogAudience = isAdmin ? 'admin' : 'reader'

  const db = useDrizzle(event)
  const { language: resolvedLang } = resolveResponseLanguage(event)
  const facet = category || genre
  const catalogQuery = {
    lang: resolvedLang,
    audience,
    sort,
    limit,
    offset,
    status: status || undefined,
    genre: facet || undefined,
    confidenceGate: sort === 'popular'
  }

  if (search) {
    const rows = await searchCatalogManga(db, { ...catalogQuery, search })
    const response = buildListResponse(event, resolvedLang, rows, limit, offset, sort, audience, facet)
    await applyCacheHeaders(event, resolvedLang, sort, audience, facet)
    return response
  }

  const cacheKey = buildCatalogListCacheKey(audience, resolvedLang, status, facet, sort, limit, offset)
  const cached = await getCachedCatalogList<ReturnType<typeof buildListResponse>>(cacheKey)
  if (cached) {
    await applyCacheHeaders(event, resolvedLang, sort, audience, facet)
    return cached
  }

  const rows = await listCatalogManga(db, catalogQuery)

  const response = buildListResponse(event, resolvedLang, rows, limit, offset)
  const ttl = sort === 'popular' || sort === 'trending'
    ? CATALOG_POPULAR_TTL_SECONDS
    : CATALOG_LIST_CACHE_TTL_SECONDS
  await setCachedCatalogList(cacheKey, response, ttl)
  await applyCacheHeaders(event, resolvedLang, sort, audience, facet)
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
