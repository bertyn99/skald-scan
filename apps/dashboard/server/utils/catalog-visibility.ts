import { ContentRating, passesPopularConfidence } from '@skald-scan/shared'
import { manga } from '@skald-scan/shared'
import { and, eq, isNull, notInArray, or, sql, type SQL } from 'drizzle-orm'

const SAFE_RATINGS = [ContentRating.General, ContentRating.Suggestive]

export function readerVisibilityFilters(confidenceGate = false): SQL[] {
  const filters: SQL[] = [
    isNull(manga.deletedAt),
    eq(manga.published, true),
    isNull(manga.mergedIntoId),
    eq(manga.popularityHidden, false),
    notInArray(manga.contentRating, [ContentRating.Mature, ContentRating.Adult])
  ]

  if (confidenceGate) {
    filters.push(sql`(${manga.likeCount} + ${manga.favoritesCount}) >= 3`)
  }

  return filters
}

export function adminVisibilityFilters(): SQL[] {
  return [isNull(manga.deletedAt)]
}

export function catalogVisibilityFilters(isAdmin: boolean, confidenceGate = false): SQL[] {
  return isAdmin ? adminVisibilityFilters() : readerVisibilityFilters(confidenceGate)
}

export function passesConfidence(likes: number, favorites: number): boolean {
  return passesPopularConfidence(likes, favorites)
}
