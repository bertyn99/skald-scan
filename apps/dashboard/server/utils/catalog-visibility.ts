import { ChapterStatus, ContentRating, chapters, manga, passesPopularConfidence } from '@skald-scan/shared'
import { and, eq, isNull, notInArray, sql, type SQL } from 'drizzle-orm'
import { createError, type H3Event } from 'h3'

import { findChapterIdInManga } from '../queries/chapters'
import { findMangaId } from '../queries/manga'
import { type DrizzleD1Database, useDrizzle } from './drizzle'

export type CatalogVisibilityLayer = 'guestCatalog' | 'memberEngage' | 'admin'

export function catalogConfidenceFilter(): SQL {
  return sql`(${manga.likeCount} + ${manga.libraryCount}) >= 3`
}

function liveMangaFilter(): SQL {
  return isNull(manga.deletedAt)
}

function guestAndMemberFilters(): SQL[] {
  return [
    liveMangaFilter(),
    eq(manga.published, true),
    isNull(manga.mergedIntoId),
    eq(manga.popularityHidden, false),
    notInArray(manga.contentRating, [ContentRating.Mature, ContentRating.Adult])
  ]
}

export function catalogLayerFilters(
  layer: CatalogVisibilityLayer,
  options: { confidence?: boolean } = {}
): SQL[] {
  switch (layer) {
    case 'admin':
      return [liveMangaFilter()]
    case 'guestCatalog': {
      const filters = guestAndMemberFilters()
      if (options.confidence) {
        filters.push(catalogConfidenceFilter())
      }
      return filters
    }
    case 'memberEngage':
      return guestAndMemberFilters()
    default: {
      const _exhaustive: never = layer
      throw new Error(`Unhandled catalog visibility layer: ${String(_exhaustive)}`)
    }
  }
}

export function readerVisibilityFilters(confidenceGate = false): SQL[] {
  return catalogLayerFilters('guestCatalog', { confidence: confidenceGate })
}

export function adminVisibilityFilters(): SQL[] {
  return catalogLayerFilters('admin')
}

export function catalogVisibilityFilters(isAdmin: boolean, confidenceGate = false): SQL[] {
  return catalogLayerFilters(isAdmin ? 'admin' : 'guestCatalog', { confidence: confidenceGate })
}

/**
 * Guest / Member chapter lists and reads: Available only.
 * Admin (and sync-status) stay unfiltered. Do not use `chapters.published`.
 */
export function chapterLayerFilters(layer: CatalogVisibilityLayer): SQL[] {
  switch (layer) {
    case 'admin':
      return []
    case 'guestCatalog':
    case 'memberEngage':
      return [eq(chapters.status, ChapterStatus.Available)]
    default: {
      const _exhaustive: never = layer
      throw new Error(`Unhandled chapter visibility layer: ${String(_exhaustive)}`)
    }
  }
}

export function chapterVisibilityFilters(isAdmin: boolean): SQL[] {
  return chapterLayerFilters(isAdmin ? 'admin' : 'guestCatalog')
}

export function catalogChapterJoin(layer: CatalogVisibilityLayer): SQL {
  return and(
    eq(chapters.mangaId, manga.id),
    ...chapterLayerFilters(layer)
  )!
}

export function passesConfidence(likes: number, libraryCount: number): boolean {
  return passesPopularConfidence(likes, libraryCount)
}

/**
 * Ensure a manga id is visible to the current caller (admin vs Guest Catalog).
 * Throws 404 on miss so unpublished / merged / mature titles cannot be probed by UUID.
 */
export async function assertMangaReadable(
  event: H3Event,
  mangaId: string,
  db: DrizzleD1Database = useDrizzle(event)
): Promise<void> {
  const isAdmin = event.context.authSession?.user?.role === 'admin'
  const row = await findMangaId(
    db,
    mangaId,
    catalogLayerFilters(isAdmin ? 'admin' : 'guestCatalog')
  )

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }
}

/**
 * Ensure a Manga may receive Member Like / Library writes.
 * Same Catalog gates as Guest browse — hidden / mature / merged titles cannot feed trending.
 */
export async function assertEngageableManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<void> {
  const row = await findMangaId(db, mangaId, catalogLayerFilters('memberEngage'))

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }
}

/**
 * Ensure a Chapter is readable by the current caller.
 * Guests and Members only see Available; Admin sees every pipeline status.
 * Throws 404 on miss so Pending / Processing / Unavailable cannot be probed by UUID.
 */
export async function assertChapterReadable(
  event: H3Event,
  mangaId: string,
  chapterId: string,
  db: DrizzleD1Database = useDrizzle(event)
): Promise<void> {
  const isAdmin = event.context.authSession?.user?.role === 'admin'
  const row = await findChapterIdInManga(
    db,
    mangaId,
    chapterId,
    chapterVisibilityFilters(isAdmin)
  )

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Chapter not found' })
  }
}
