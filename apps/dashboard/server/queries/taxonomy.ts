import {
  chapters,
  manga,
  mangaCategories,
  mangaTranslations,
  type InsertMangaCategory,
  type Manga,
  type MangaCategory,
  type MangaTranslation
} from '@skald-scan/shared'
import { and, count, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'

import { resolvedCatalogTitle } from './catalog'
import { catalogChapterJoin, catalogLayerFilters } from '../utils/catalog-visibility'
import type { DrizzleD1Database } from '../utils/drizzle'
import type { CatalogAudience } from '../utils/nitro-cache'

export type TaxonomyImportRow = Pick<Manga,
  | 'originFormat'
  | 'isWebtoon'
  | 'contentRating'
  | 'sourceSeedScore'
  | 'canonicalOriginalLang'
>

export type TaxonomyBackfillRow = Pick<Manga,
  'contentRating' | 'canonicalOriginalLang' | 'originFormat'
>

export type DiscoverMangaRow = Pick<Manga,
  | 'id'
  | 'coverUrl'
  | 'status'
  | 'updatedAt'
  | 'originFormat'
  | 'isWebtoon'
  | 'canonicalOriginalLang'
> & {
  title: string
  chapterCount: number
}

export async function getTaxonomyImportRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<TaxonomyImportRow | null> {
  const row = await db.select({
    originFormat: manga.originFormat,
    isWebtoon: manga.isWebtoon,
    contentRating: manga.contentRating,
    sourceSeedScore: manga.sourceSeedScore,
    canonicalOriginalLang: manga.canonicalOriginalLang
  })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row ?? null
}

export async function getTaxonomyBackfillRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<TaxonomyBackfillRow | null> {
  const row = await db.select({
    contentRating: manga.contentRating,
    canonicalOriginalLang: manga.canonicalOriginalLang,
    originFormat: manga.originFormat
  })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row ?? null
}

export async function getMangaTags(
  db: DrizzleD1Database,
  mangaId: string
): Promise<string | null> {
  const row = await db.select({ tags: manga.tags })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row?.tags ?? null
}

export async function listTranslationTagsForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<Array<Pick<MangaTranslation, 'tags'>>> {
  return db.select({ tags: mangaTranslations.tags })
    .from(mangaTranslations)
    .where(eq(mangaTranslations.mangaId, mangaId))
    .all()
}

export async function replaceMangaCategories(
  db: DrizzleD1Database,
  mangaId: string,
  categories: Array<Pick<InsertMangaCategory, 'facet' | 'category'>>
): Promise<void> {
  await db.delete(mangaCategories).where(eq(mangaCategories.mangaId, mangaId))
  if (categories.length > 0) {
    await db.insert(mangaCategories).values(
      categories.map(c => ({
        mangaId,
        facet: c.facet,
        category: c.category
      }))
    )
  }
}

export async function listCategoriesForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaCategory[]> {
  return db.select()
    .from(mangaCategories)
    .where(eq(mangaCategories.mangaId, mangaId))
    .all()
}

export async function insertCategoryIgnoreConflict(
  db: DrizzleD1Database,
  values: Pick<InsertMangaCategory, 'mangaId' | 'facet' | 'category'>
): Promise<void> {
  await db.insert(mangaCategories)
    .values(values)
    .onConflictDoNothing()
}

export async function deleteCategoriesForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<void> {
  await db.delete(mangaCategories).where(eq(mangaCategories.mangaId, mangaId))
}

export async function listDiscoverManga(
  db: DrizzleD1Database,
  query: {
    lang: string
    audience: CatalogAudience
    extraFilters?: SQL[]
    orderBy: SQL[]
    limit: number
  }
): Promise<DiscoverMangaRow[]> {
  const title = resolvedCatalogTitle()
  const layer = query.audience === 'admin' ? 'admin' as const : 'guestCatalog' as const
  const filters = [
    ...catalogLayerFilters(layer),
    ...(query.extraFilters ?? [])
  ]
  const rows = await db.select({
    id: manga.id,
    title,
    coverUrl: manga.coverUrl,
    status: manga.status,
    updatedAt: manga.updatedAt,
    originFormat: manga.originFormat,
    isWebtoon: manga.isWebtoon,
    canonicalOriginalLang: manga.canonicalOriginalLang,
    chapterCount: count(sql`distinct ${sql.raw('chapters.id')}`)
  })
    .from(manga)
    .leftJoin(mangaTranslations, and(
      eq(mangaTranslations.mangaId, manga.id),
      eq(mangaTranslations.language, query.lang)
    ))
    .leftJoin(chapters, catalogChapterJoin(layer))
    .where(and(...filters))
    .groupBy(manga.id)
    .orderBy(...query.orderBy)
    .limit(query.limit)
    .all()

  return rows.map(row => ({
    id: row.id,
    title: row.title,
    coverUrl: row.coverUrl,
    status: row.status,
    updatedAt: row.updatedAt,
    originFormat: row.originFormat,
    isWebtoon: row.isWebtoon,
    canonicalOriginalLang: row.canonicalOriginalLang,
    chapterCount: Number(row.chapterCount) || 0
  }))
}

export async function listDiscoverMangaByIds(
  db: DrizzleD1Database,
  query: {
    lang: string
    audience: CatalogAudience
    ids: string[]
  }
): Promise<DiscoverMangaRow[]> {
  if (query.ids.length === 0) return []

  const rows = await listDiscoverManga(db, {
    lang: query.lang,
    audience: query.audience,
    extraFilters: [inArray(manga.id, query.ids)],
    orderBy: [sql`${manga.id}`],
    limit: query.ids.length
  })

  const byId = new Map(rows.map(row => [row.id, row]))
  return query.ids.flatMap((id) => {
    const row = byId.get(id)
    return row ? [row] : []
  })
}

export async function countGenreInventory(
  db: DrizzleD1Database,
  category: string,
  audience: CatalogAudience
): Promise<number> {
  const inventory = await db.select({ count: count() })
    .from(manga)
    .innerJoin(mangaCategories, and(
      eq(mangaCategories.mangaId, manga.id),
      eq(mangaCategories.facet, 'genre'),
      eq(mangaCategories.category, category)
    ))
    .where(and(...catalogLayerFilters(audience === 'admin' ? 'admin' : 'guestCatalog')))
    .get()
  return Number(inventory?.count ?? 0)
}

export async function listMangaIdsWithoutCategories(
  db: DrizzleD1Database,
  limit: number,
  offset: number,
  force: boolean
): Promise<Array<Pick<Manga, 'id'>>> {
  return db.select({ id: manga.id })
    .from(manga)
    .where(and(
      isNull(manga.deletedAt),
      force
        ? sql`1=1`
        : sql`NOT EXISTS (SELECT 1 FROM manga_categories mc WHERE mc.manga_id = ${manga.id})`
    ))
    .limit(limit)
    .offset(offset)
    .all()
}
