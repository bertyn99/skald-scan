import type {
  OriginFormat } from '@skald-scan/shared'
import {
  DISCOVER_GENRE_RAIL_ORDER,
  manga,
  suggestedReadingModeFromFormat
} from '@skald-scan/shared'
import { asc, desc, sql, type SQL } from 'drizzle-orm'

import { countGenreInventory, listDiscoverManga } from '../queries/taxonomy'
import { catalogConfidenceFilter } from '../utils/catalog-visibility'
import type { DrizzleD1Database } from '../utils/drizzle'

const POPULAR_LIMIT = 12
const RISING_LIMIT = 12
const RAIL_LIMIT = 8
const MIN_RAIL_INVENTORY = 8
const DISCOVER_AUDIENCE = 'reader' as const

export type DiscoverMangaItem = {
  id: string
  title: string
  coverUrl: string | null
  status: string
  chapterCount: number
  updatedAt: number
  originFormat?: string | null
  isWebtoon?: boolean
  suggestedReadingMode?: string | null
}

export type DiscoverResponse = {
  popular: DiscoverMangaItem[]
  rising: DiscoverMangaItem[]
  byCategory: Array<{
    category: string
    facet: 'genre'
    label: string
    manga: DiscoverMangaItem[]
  }>
  resolvedLanguage: string
  generatedAt: number
}

export function mapDiscoverRow(row: Awaited<ReturnType<typeof listDiscoverManga>>[number]): DiscoverMangaItem {
  return {
    id: row.id,
    title: row.title,
    coverUrl: row.coverUrl,
    status: row.status,
    chapterCount: row.chapterCount,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.getTime() : Number(row.updatedAt ?? 0),
    originFormat: row.originFormat,
    isWebtoon: row.isWebtoon ?? false,
    suggestedReadingMode: suggestedReadingModeFromFormat(
      row.originFormat as OriginFormat | null,
      row.isWebtoon ?? false,
      row.canonicalOriginalLang
    )
  }
}

function excludeMangaIds(ids: string[]): SQL[] {
  if (ids.length === 0) return []
  return [sql`${manga.id} NOT IN (${sql.join(ids.map(id => sql`${id}`), sql`, `)})`]
}

export async function buildDiscoverFeed(
  db: DrizzleD1Database,
  lang: string
): Promise<DiscoverResponse> {
  const popularityOrder = [desc(manga.popularityScore), asc(manga.id)]

  const popularGated = (await listDiscoverManga(db, {
    lang,
    audience: DISCOVER_AUDIENCE,
    extraFilters: [catalogConfidenceFilter()],
    orderBy: popularityOrder,
    limit: POPULAR_LIMIT
  })).map(mapDiscoverRow)

  let popular = popularGated
  if (popular.length < POPULAR_LIMIT) {
    const picked = new Set(popular.map(p => p.id))
    const seedFill = (await listDiscoverManga(db, {
      lang,
      audience: DISCOVER_AUDIENCE,
      extraFilters: [
        sql`(${manga.sourceSeedScore} > 0 OR ${manga.sourceSeedOverride} IS NOT NULL)`,
        ...excludeMangaIds([...picked])
      ],
      orderBy: popularityOrder,
      limit: POPULAR_LIMIT - popular.length
    })).map(mapDiscoverRow)
    popular = [...popular, ...seedFill]
    for (const item of seedFill) picked.add(item.id)
  }

  if (popular.length < POPULAR_LIMIT) {
    const picked = new Set(popular.map(p => p.id))
    const ungated = (await listDiscoverManga(db, {
      lang,
      audience: DISCOVER_AUDIENCE,
      extraFilters: excludeMangaIds([...picked]),
      orderBy: popularityOrder,
      limit: POPULAR_LIMIT - popular.length
    })).map(mapDiscoverRow)
    popular = [...popular, ...ungated]
  }

  const rising = (await listDiscoverManga(db, {
    lang,
    audience: DISCOVER_AUDIENCE,
    orderBy: [desc(manga.trendingScore), asc(manga.id)],
    limit: RISING_LIMIT
  })).map(mapDiscoverRow)

  const byCategory: DiscoverResponse['byCategory'] = []
  for (const category of DISCOVER_GENRE_RAIL_ORDER) {
    if (byCategory.length >= 6) break

    const inventory = await countGenreInventory(db, category, DISCOVER_AUDIENCE)
    if (inventory < MIN_RAIL_INVENTORY) continue

    const rail = (await listDiscoverManga(db, {
      lang,
      audience: DISCOVER_AUDIENCE,
      extraFilters: [sql`EXISTS (
          SELECT 1 FROM manga_categories mc
          WHERE mc.manga_id = ${manga.id}
            AND mc.facet = 'genre'
            AND mc.category = ${category}
        )`],
      orderBy: popularityOrder,
      limit: RAIL_LIMIT
    })).map(mapDiscoverRow)

    if (rail.length === 0) continue

    byCategory.push({
      category,
      facet: 'genre',
      label: category.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
      manga: rail
    })
  }

  return {
    popular,
    rising,
    byCategory,
    resolvedLanguage: lang,
    generatedAt: Date.now()
  }
}
