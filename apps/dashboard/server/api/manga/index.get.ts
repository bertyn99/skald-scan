import { chapters, manga, mangaTranslations } from '@skald-scan/shared'
import { and, asc, count, desc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { createError, defineEventHandler, setResponseHeader, type H3Event } from 'h3'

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

// Wrap each whitespace-separated token as an FTS5 prefix phrase, then AND them.
// Per-token phrasing handles multi-word queries and avoids FTS5 syntax errors
// on inputs like `es-la` (the hyphen would otherwise be parsed as NOT).
const buildFtsQuery = (search: string): string =>
  search
    .split(/\s+/)
    .filter(Boolean)
    .map(token => `"${token.replace(/"/g, '""')}"*`)
    .join(' ')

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

  // Coalesce the localized title over the canonical one. Uses the storage
  // column name `title` on the manga_translations join — Drizzle emits the
  // table name verbatim (no alias), so we reference `manga_translations.title`.
  const resolvedTitle = sql<string>`coalesce(${mangaTranslations.title}, ${manga.title})`.as('resolved_title')

  const baseFilters = [
    ...catalogVisibilityFilters(isAdmin, sort === 'popular')
  ]
  if (status) {
    baseFilters.push(eq(manga.status, status))
  }
  const facetFilter = category || genre
  if (facetFilter) {
    baseFilters.push(catalogGenreFilter(facetFilter))
  }

  const orderBy = catalogListOrderBy(sort, resolvedTitle) as SQL[]

  const translationsJoin = and(
    eq(mangaTranslations.mangaId, manga.id),
    eq(mangaTranslations.language, resolvedLang)
  )

  // Search path: build the candidate rowid set ONCE via a parameterized CTE
  // that unions both FTS tables (canonical title/description + localized
  // title/description/alt_titles). We then JOIN manga to that CTE.
  // Ranking uses bm25 inside each FTS branch of the CTE so the function is
  // always in scope; the outer query orders by the precomputed rank.
  if (search) {
    const ftsQuery = buildFtsQuery(search)
    const rows = await db.select({
      id: manga.id,
      title: resolvedTitle,
      coverUrl: manga.coverUrl,
      status: manga.status,
      updatedAt: manga.updatedAt,
      chapterCount: count(chapters.id),
      total: sql<number>`count(*) OVER ()`.as('total')
    })
      .from(sql`(
        WITH canonical(rowid, rank) AS (
          SELECT rowid, bm25(manga_fts) FROM manga_fts WHERE manga_fts MATCH ${ftsQuery}
        ),
        localized(rowid, rank) AS (
          SELECT manga.rowid, bm25(manga_translations_fts)
          FROM manga_translations_fts
          JOIN manga_translations ON manga_translations.rowid = manga_translations_fts.rowid
          JOIN manga ON manga.id = manga_translations.manga_id
          WHERE manga_translations_fts MATCH ${ftsQuery}
        )
        SELECT rowid, MIN(rank) AS rank
        FROM (
          SELECT rowid, rank FROM canonical
          UNION
          SELECT rowid, rank FROM localized
        )
        GROUP BY rowid
      ) AS matches`)
      .innerJoin(manga, sql`manga.rowid = matches.rowid`)
      .leftJoin(mangaTranslations, translationsJoin)
      .leftJoin(chapters, eq(chapters.mangaId, manga.id))
      .where(and(...baseFilters))
      .groupBy(manga.id)
      .orderBy(
        ...(sort === 'popular' || sort === 'trending'
          ? [...catalogListOrderBy(sort, resolvedTitle), sql`MIN(matches.rank)`]
          : [sql`MIN(matches.rank)`])
      )
      .limit(limit)
      .offset(offset)
      .all()

    const response = buildListResponse(event, resolvedLang, rows, limit, offset, sort, audience, category || genre)
    await applyCacheHeaders(event, resolvedLang, sort, audience, category || genre)
    return response
  }

  // Non-search path: LEFT JOIN translations for the resolved language only.
  const cacheKey = buildCatalogListCacheKey(audience, resolvedLang, status, category || genre, sort, limit, offset)
  const cached = await getCachedCatalogList<ReturnType<typeof buildListResponse>>(cacheKey)
  if (cached) {
    await applyCacheHeaders(event, resolvedLang, sort, audience, category || genre)
    return cached
  }

  const rows = await db.select({
    id: manga.id,
    title: resolvedTitle,
    coverUrl: manga.coverUrl,
    status: manga.status,
    updatedAt: manga.updatedAt,
    chapterCount: count(chapters.id),
    total: sql<number>`count(*) OVER ()`.as('total')
  })
    .from(manga)
    .leftJoin(mangaTranslations, translationsJoin)
    .leftJoin(chapters, eq(chapters.mangaId, manga.id))
    .where(and(...baseFilters))
    .groupBy(manga.id)
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset)
    .all()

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
  rows: Array<{ total: number | null } & Record<string, unknown>>,
  limit: number,
  offset: number,
  sort: CatalogListSort = 'updated',
  audience: CatalogAudience = 'reader',
  category = ''
) {
  const total = rows.length > 0 ? Number(rows[0]?.total ?? 0) : 0

  return {
    manga: rows.map(({ total: _t, updatedAt, ...row }) => ({
      id: row.id as string,
      title: row.title as string,
      coverUrl: (row.coverUrl as string | null) ?? null,
      status: row.status as string,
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

function catalogListOrderBy(
  sort: CatalogListSort,
  resolvedTitle: Parameters<typeof asc>[0]
): SQL[] {
  switch (sort) {
    case 'title_asc':
      return [asc(resolvedTitle), asc(manga.title), asc(manga.id)]
    case 'title_desc':
      return [desc(resolvedTitle), desc(manga.title), desc(manga.id)]
    case 'updated':
      return [desc(manga.updatedAt), desc(manga.createdAt)]
    case 'popular':
      return [desc(manga.popularityScore), asc(manga.id)]
    case 'trending':
      return [desc(manga.trendingScore), asc(manga.id)]
    default: {
      const _exhaustive: never = sort
      return _exhaustive
    }
  }
}
