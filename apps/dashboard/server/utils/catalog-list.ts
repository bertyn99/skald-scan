import { manga, mangaTranslations } from '@skald-scan/shared'
import { sql, type SQL } from 'drizzle-orm'
import { createError } from 'h3'

export type CatalogListSort = 'updated' | 'title_asc' | 'title_desc' | 'popular' | 'trending'

export function parseCatalogListSort(value: unknown): CatalogListSort {
  const normalized = typeof value === 'string'
    ? value.trim()
    : Array.isArray(value)
      ? String(value[0] ?? '').trim()
      : ''

  if (!normalized || normalized === 'updated') {
    return 'updated'
  }

  if (
    normalized === 'title_asc'
    || normalized === 'title_desc'
    || normalized === 'popular'
    || normalized === 'trending'
  ) {
    return normalized
  }

  throw createError({
    statusCode: 400,
    statusMessage: 'sort must be one of: updated, title_asc, title_desc, popular, trending'
  })
}

export function parseCatalogCategory(value: unknown): string {
  return parseCatalogGenre(value)
}

export function parseCatalogGenre(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return ''
  }

  const normalized = Array.isArray(value) ? value[0] : value
  return String(normalized).trim()
}

/** Match a genre tag on resolved tags (translation row for lang, else canonical). */
export function catalogGenreFilter(genre: string): SQL {
  return sql`(
    EXISTS (
      SELECT 1 FROM manga_categories mc
      WHERE mc.manga_id = ${manga.id}
        AND mc.facet = 'genre'
        AND lower(mc.category) = lower(${genre})
    )
    OR EXISTS (
      SELECT 1 FROM json_each(coalesce(${mangaTranslations.tags}, ${manga.tags}, '[]'))
      WHERE lower(trim(json_each.value)) = lower(${genre})
    )
  )`
}
