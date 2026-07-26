import { createError } from 'h3'

import {
  getAdminPopularityRow,
  getMangaRowById,
  type MangaFieldPatch,
  updateMangaFields
} from '../../queries/popularity'
import type { DrizzleD1Database } from '../../utils/drizzle'
import { recomputeMangaPopularity } from './recompute-manga'

export type PopularityPutInput = {
  popularityHidden?: boolean
  boostFactor?: number | null
  boostUntil?: number | null
  sourceSeedOverride?: number | null
}

export async function getAdminPopularitySnapshot(
  db: DrizzleD1Database,
  mangaId: string
) {
  const row = await getAdminPopularityRow(db, mangaId)
  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  return {
    mangaId: row.id,
    likeCount: row.likeCount ?? 0,
    favoritesCount: row.favoritesCount ?? 0,
    likeFavoritesOverlapCount: row.likeFavoritesOverlapCount ?? 0,
    popularityScore: row.popularityScore ?? 0,
    trendingScore: row.trendingScore ?? 0,
    sourceSeedScore: row.sourceSeedScore ?? 0,
    sourceSeedOverride: row.sourceSeedOverride ?? null,
    popularityHidden: row.popularityHidden ?? false,
    boostFactor: row.popularityBoostFactor ?? 1,
    boostUntilMs: row.popularityBoostUntil?.getTime() ?? null,
    scoresUpdatedAt: row.scoresUpdatedAt?.getTime() ?? null
  }
}

export async function updateAdminPopularity(
  db: DrizzleD1Database,
  mangaId: string,
  body: PopularityPutInput
) {
  const row = await getMangaRowById(db, mangaId)
  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const updates: MangaFieldPatch = {}
  if (body.popularityHidden !== undefined) updates.popularityHidden = body.popularityHidden
  if (body.boostFactor !== undefined) updates.popularityBoostFactor = body.boostFactor ?? 1
  if (body.boostUntil !== undefined) {
    updates.popularityBoostUntil = body.boostUntil != null ? new Date(body.boostUntil) : null
  }
  if (body.sourceSeedOverride !== undefined) updates.sourceSeedOverride = body.sourceSeedOverride

  if (Object.keys(updates).length > 0) {
    await updateMangaFields(db, mangaId, updates)
  }

  return recomputeMangaPopularity(db, mangaId)
}
