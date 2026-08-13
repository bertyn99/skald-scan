import { chapters, manga, mangaTranslations } from '@skald-scan/shared'
import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm'

import type { CatalogListSort } from '../utils/catalog-list'
import type { DrizzleD1Database } from '../utils/drizzle'

export type CatalogListRow = {
  id: string
  title: string
  coverUrl: string | null
  status: string
  updatedAt: Date | number | null
  chapterCount: number
  total: number | null
}

function resolvedTitle() {
  return sql<string>`coalesce(${mangaTranslations.title}, ${manga.title})`.as('resolved_title')
}

function translationsJoin(lang: string) {
  return and(
    eq(mangaTranslations.mangaId, manga.id),
    eq(mangaTranslations.language, lang)
  )
}

export function catalogListOrderBy(
  sort: CatalogListSort,
  title: ReturnType<typeof resolvedTitle>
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
  lang: string,
  filters: SQL[],
  sort: CatalogListSort,
  limit: number,
  offset: number
): Promise<CatalogListRow[]> {
  const title = resolvedTitle()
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
    .leftJoin(mangaTranslations, translationsJoin(lang))
    .leftJoin(chapters, eq(chapters.mangaId, manga.id))
    .where(and(...filters))
    .groupBy(manga.id)
    .orderBy(...catalogListOrderBy(sort, title))
    .limit(limit)
    .offset(offset)
    .all()

  return mapCatalogRows(rows)
}

export async function searchCatalogManga(
  db: DrizzleD1Database,
  lang: string,
  search: string,
  filters: SQL[],
  sort: CatalogListSort,
  limit: number,
  offset: number
): Promise<CatalogListRow[]> {
  const title = resolvedTitle()
  const ftsQuery = buildFtsQuery(search)
  const rankOrder = sort === 'popular' || sort === 'trending'
    ? [...catalogListOrderBy(sort, title), sql`MIN(matches.rank)`]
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
    .leftJoin(mangaTranslations, translationsJoin(lang))
    .leftJoin(chapters, eq(chapters.mangaId, manga.id))
    .where(and(...filters))
    .groupBy(manga.id)
    .orderBy(...rankOrder)
    .limit(limit)
    .offset(offset)
    .all()

  return mapCatalogRows(rows)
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
