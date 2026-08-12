import { ContentRating, manga, passesPopularConfidence } from '@skald-scan/shared'
import { and, eq, isNull, notInArray, sql, type SQL } from 'drizzle-orm'
import { createError, type H3Event } from 'h3'

import { type DrizzleD1Database, useDrizzle } from './drizzle'

export function readerVisibilityFilters(confidenceGate = false): SQL[] {
  const filters: SQL[] = [
    isNull(manga.deletedAt),
    eq(manga.published, true),
    isNull(manga.mergedIntoId),
    eq(manga.popularityHidden, false),
    notInArray(manga.contentRating, [ContentRating.Mature, ContentRating.Adult])
  ]

  if (confidenceGate) {
    filters.push(sql`(${manga.likeCount} + ${manga.libraryCount}) >= 3`)
  }

  return filters
}

export function adminVisibilityFilters(): SQL[] {
  return [isNull(manga.deletedAt)]
}

export function catalogVisibilityFilters(isAdmin: boolean, confidenceGate = false): SQL[] {
  return isAdmin ? adminVisibilityFilters() : readerVisibilityFilters(confidenceGate)
}

export function passesConfidence(likes: number, libraryCount: number): boolean {
  return passesPopularConfidence(likes, libraryCount)
}

/**
 * Ensure a manga id is visible to the current caller (admin vs public catalog rules).
 * Throws 404 on miss so unpublished / merged / mature titles cannot be probed by UUID.
 */
export async function assertMangaReadable(
  event: H3Event,
  mangaId: string,
  db: DrizzleD1Database = useDrizzle(event)
): Promise<void> {
  const isAdmin = event.context.authSession?.user?.role === 'admin'
  const row = await db.select({ id: manga.id })
    .from(manga)
    .where(and(eq(manga.id, mangaId), ...catalogVisibilityFilters(isAdmin)))
    .get()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }
}
