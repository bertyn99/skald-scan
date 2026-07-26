import {
  computePopularityScore,
  computeTrendingScore
} from '@skald-scan/shared'

import {
  countEngagementCounters,
  countTrending7dForManga
} from '../../queries/engagement'
import {
  getPopularityRecomputeRow,
  updatePopularityScores
} from '../../queries/popularity'
import type { DrizzleD1Database } from '../../utils/drizzle'

export type PopularitySnapshot = {
  mangaId: string
  likeCount: number
  favoritesCount: number
  likeFavoritesOverlapCount: number
  popularityScore: number
  trendingScore: number
  sourceSeedScore: number
  sourceSeedOverride: number | null
  popularityHidden: boolean
  boostFactor: number
  boostUntilMs: number | null
  scoresUpdatedAt: number
}

export async function recomputeMangaPopularity(
  db: DrizzleD1Database,
  mangaId: string,
  nowMs = Date.now()
): Promise<PopularitySnapshot | null> {
  const row = await getPopularityRecomputeRow(db, mangaId)
  if (!row || row.deletedAt) {
    return null
  }

  const { likes, favorites, overlap } = await countEngagementCounters(db, mangaId)
  const trending7d = await countTrending7dForManga(db, mangaId, nowMs)
  const trendingScore = computeTrendingScore(
    trending7d.likes,
    trending7d.favorites,
    trending7d.overlap
  )

  const boostUntilMs = row.popularityBoostUntil?.getTime() ?? null
  const popularityScore = computePopularityScore({
    likes,
    favorites,
    overlap,
    seed: row.sourceSeedScore ?? 0,
    override: row.sourceSeedOverride ?? null,
    seedSetAtMs: row.sourceSeedSetAt?.getTime() ?? null,
    hidden: row.popularityHidden ?? false,
    boostFactor: row.popularityBoostFactor ?? 1,
    boostUntilMs,
    nowMs
  })

  const scoresUpdatedAt = new Date(nowMs)
  await updatePopularityScores(db, mangaId, {
    likeCount: likes,
    favoritesCount: favorites,
    likeFavoritesOverlapCount: overlap,
    popularityScore,
    trendingScore,
    scoresUpdatedAt
  })

  return {
    mangaId,
    likeCount: likes,
    favoritesCount: favorites,
    likeFavoritesOverlapCount: overlap,
    popularityScore,
    trendingScore,
    sourceSeedScore: row.sourceSeedScore ?? 0,
    sourceSeedOverride: row.sourceSeedOverride ?? null,
    popularityHidden: row.popularityHidden ?? false,
    boostFactor: row.popularityBoostFactor ?? 1,
    boostUntilMs,
    scoresUpdatedAt: nowMs
  }
}

export async function recomputeMangaPopularityBatch(
  db: DrizzleD1Database,
  mangaIds: string[]
): Promise<number> {
  let updated = 0
  for (const mangaId of mangaIds) {
    const result = await recomputeMangaPopularity(db, mangaId)
    if (result) updated++
  }
  return updated
}
