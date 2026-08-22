import { chapters, manga, mangaTranslations, type Manga } from '@skald-scan/shared'
import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm'

import { catalogGenreFilter, type CatalogListSort } from '../utils/catalog-list'
import { catalogChapterJoin, catalogLayerFilters } from '../utils/catalog-visibility'
import type { DrizzleD1Database } from '../utils/drizzle'
import type { CatalogAudience } from '../utils/nitro-cache'

export type CatalogListRow = {
  id: string
  title: string
  coverUrl: string | null
  status: string
  updatedAt: Date | number | null
  chapterCount: number
  total: number | null
}

export type MangaDetailRow = Pick<Manga,
  | 'id'
  | 'title'
  | 'description'
  | 'coverUrl'
  | 'status'
  | 'mangaDexId'
  | 'author'
  | 'artist'
  | 'tags'
  | 'likeCount'
  | 'originFormat'
  | 'isWebtoon'
  | 'canonicalOriginalLang'
  | 'createdAt'
  | 'updatedAt'
>

export type CatalogQuery = {
  audience: CatalogAudience
  confidenceGate?: boolean
  status?: string
  genre?: string
}

export type CatalogListQuery = CatalogQuery & {
  lang: string
  sort: CatalogListSort
  limit: number
  offset: number
}

export function resolvedCatalogTitle() {
  return sql<string>`coalesce(${mangaTranslations.title}, ${manga.title})`.as('resolved_title')
}

function translationsJoin(lang: string) {
  return and(
    eq(mangaTranslations.mangaId, manga.id),
    eq(mangaTranslations.language, lang)
  )
}

function catalogListLayer(query: Pick<CatalogQuery, 'audience'>) {
  return query.audience === 'admin' ? 'admin' as const : 'guestCatalog' as const
}

function catalogQueryFilters(query: CatalogQuery): SQL[] {
  const filters = catalogLayerFilters(
    catalogListLayer(query),
    { confidence: query.confidenceGate ?? false }
  )
  if (query.status) {
    filters.push(eq(manga.status, query.status))
  }
  if (query.genre) {
    filters.push(catalogGenreFilter(query.genre))
  }
  return filters
}

export function catalogListOrderBy(
  sort: CatalogListSort,
  title: ReturnType<typeof resolvedCatalogTitle>
): SQL[] {
  switch (sort) {
    case 'title_asc':
      return [asc(title), asc(manga.title), asc(manga.id)]
    case 'title_desc':
      return [desc(title), desc(manga.title), desc(manga.id)]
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

/** Wrap each whitespace-separated token as an FTS5 prefix phrase. */
export function buildFtsQuery(search: string): string {
  return search
    .split(/\s+/)
    .filter(Boolean)
    .map(token => `"${token.replace(/"/g, '""')}"*`)
    .join(' ')
}

function mapCatalogRows(
  rows: Array<{
    id: string
    title: string
    coverUrl: string | null
    status: string
    updatedAt: Date | number | null
    chapterCount: number | null
    total: number | null
  }>
): CatalogListRow[] {
  return rows.map(row => ({
    id: row.id,
    title: row.title,
    coverUrl: row.coverUrl,
    status: row.status,
    updatedAt: row.updatedAt,
    chapterCount: Number(row.chapterCount) || 0,
    total: row.total
  }))
}

export async function listCatalogManga(
  db: DrizzleD1Database,
  query: CatalogListQuery
): Promise<CatalogListRow[]> {
  const title = resolvedCatalogTitle()
  const filters = catalogQueryFilters(query)
  const rows = await db.select({
    id: manga.id,
    title,
    coverUrl: manga.coverUrl,
    status: manga.status,
    updatedAt: manga.updatedAt,
    chapterCount: count(chapters.id),
    total: sql<number>`count(*) OVER ()`.as('total')
  })
    .from(manga)
    .leftJoin(mangaTranslations, translationsJoin(query.lang))
    .leftJoin(chapters, catalogChapterJoin(catalogListLayer(query)))
    .where(and(...filters))
    .groupBy(manga.id)
    .orderBy(...catalogListOrderBy(query.sort, title))
    .limit(query.limit)
    .offset(query.offset)
    .all()

  return mapCatalogRows(rows)
}

export async function searchCatalogManga(
  db: DrizzleD1Database,
  query: CatalogListQuery & { search: string }
): Promise<CatalogListRow[]> {
  const title = resolvedCatalogTitle()
  const filters = catalogQueryFilters(query)
  const ftsQuery = buildFtsQuery(query.search)
  const rankOrder = query.sort === 'popular' || query.sort === 'trending'
    ? [...catalogListOrderBy(query.sort, title), sql`MIN(matches.rank)`]
    : [sql`MIN(matches.rank)`]

  const rows = await db.select({
    id: manga.id,
    title,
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
    .leftJoin(mangaTranslations, translationsJoin(query.lang))
    .leftJoin(chapters, catalogChapterJoin(catalogListLayer(query)))
    .where(and(...filters))
    .groupBy(manga.id)
    .orderBy(...rankOrder)
    .limit(query.limit)
    .offset(query.offset)
    .all()

  return mapCatalogRows(rows)
}

export async function getMangaDetailRow(
  db: DrizzleD1Database,
  mangaId: string,
  query: Pick<CatalogQuery, 'audience'>
): Promise<MangaDetailRow | null> {
  const row = await db.select({
    id: manga.id,
    title: manga.title,
    description: manga.description,
    coverUrl: manga.coverUrl,
    status: manga.status,
    mangaDexId: manga.mangaDexId,
    author: manga.author,
    artist: manga.artist,
    tags: manga.tags,
    likeCount: manga.likeCount,
    originFormat: manga.originFormat,
    isWebtoon: manga.isWebtoon,
    canonicalOriginalLang: manga.canonicalOriginalLang,
    createdAt: manga.createdAt,
    updatedAt: manga.updatedAt
  })
    .from(manga)
    .where(and(eq(manga.id, mangaId), ...catalogQueryFilters(query)))
    .get()
  return row ?? null
}

export async function listGenreInventory(db: DrizzleD1Database): Promise<string[]> {
  const rows = await db.select({
    genre: sql<string>`min(trim(value))`.as('genre')
  })
    .from(sql`(
      SELECT trim(json_each.value) AS value
      FROM manga, json_each(coalesce(manga.tags, '[]'))
      WHERE manga.deleted_at IS NULL
        AND trim(json_each.value) != ''
      UNION
      SELECT trim(json_each.value) AS value
      FROM manga_translations
      INNER JOIN manga ON manga.id = manga_translations.manga_id
      , json_each(coalesce(manga_translations.tags, '[]'))
      WHERE manga.deleted_at IS NULL
        AND trim(json_each.value) != ''
    ) AS tag_values`)
    .groupBy(sql`lower(trim(value))`)
    .orderBy(sql`lower(trim(value))`)
    .all()

  return rows
    .map(row => row.genre)
    .filter((name): name is string => Boolean(name))
}
