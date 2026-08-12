import { computeTrendingScore } from '@skald-scan/shared'

import {
  listLibraryAdds7dByManga,
  listLikes7dByManga,
  listOverlap7dByManga
} from '../queries/engagement'
import {
  listPopularityDecayCandidateIds,
  listStaleTrendingMangaIds,
  updateTrendingScore
} from '../queries/popularity'
import { invalidateDiscoverCache, invalidateCatalogSortKeys } from '../utils/nitro-cache'
import type { DrizzleD1Database } from '../utils/drizzle'
import { recomputeMangaPopularity } from './popularity/recompute-manga'

const MAX_WRITES_PER_TICK = 500
const TRENDING_PAGE_SIZE = 100

export type MaintainPopularityResult = {
  trendingUpdated: number
  cooled: number
  decayUpdated: number
  truncated: boolean
}

export async function maintainPopularity(
  db: DrizzleD1Database,
  nowMs = Date.now()
): Promise<MaintainPopularityResult> {
  const cutoff = nowMs - 7 * 86_400_000
  let writes = 0
  let trendingUpdated = 0
  let cooled = 0
  let decayUpdated = 0
  let truncated = false

  const [likes7d, library7d, overlap7d] = await Promise.all([
    listLikes7dByManga(db, cutoff),
    listLibraryAdds7dByManga(db, cutoff),
    listOverlap7dByManga(db, cutoff)
  ])

  const trendingMap = new Map<string, { likes: number, libraryCount: number, overlap: number }>()
  for (const row of likes7d) {
    const entry = trendingMap.get(row.mangaId) ?? { likes: 0, libraryCount: 0, overlap: 0 }
    entry.likes = Number(row.count)
    trendingMap.set(row.mangaId, entry)
  }
  for (const row of library7d) {
    const entry = trendingMap.get(row.mangaId) ?? { likes: 0, libraryCount: 0, overlap: 0 }
    entry.libraryCount = Number(row.count)
    trendingMap.set(row.mangaId, entry)
  }
  for (const row of overlap7d) {
    const entry = trendingMap.get(row.mangaId) ?? { likes: 0, libraryCount: 0, overlap: 0 }
    entry.overlap = Number(row.count)
    trendingMap.set(row.mangaId, entry)
  }

  const activeIds = [...trendingMap.keys()]
  const scoresUpdatedAt = new Date(nowMs)

  for (let i = 0; i < activeIds.length; i += TRENDING_PAGE_SIZE) {
    if (writes >= MAX_WRITES_PER_TICK) {
      truncated = true
      break
    }
    const chunk = activeIds.slice(i, i + TRENDING_PAGE_SIZE)
    for (const mangaId of chunk) {
      const stats = trendingMap.get(mangaId)!
      const score = computeTrendingScore(stats.likes, stats.libraryCount, stats.overlap)
      await updateTrendingScore(db, mangaId, score, scoresUpdatedAt)
      trendingUpdated++
      writes++
    }
  }

  if (!truncated) {
    const staleIds = await listStaleTrendingMangaIds(
      db,
      activeIds,
      MAX_WRITES_PER_TICK - writes
    )

    for (const mangaId of staleIds) {
      if (writes >= MAX_WRITES_PER_TICK) {
        truncated = true
        break
      }
      await updateTrendingScore(db, mangaId, 0, scoresUpdatedAt)
      cooled++
      writes++
    }
  }

  const decayIds = await listPopularityDecayCandidateIds(
    db,
    nowMs,
    MAX_WRITES_PER_TICK - writes
  )

  for (const mangaId of decayIds) {
    if (writes >= MAX_WRITES_PER_TICK) {
      truncated = true
      break
    }
    await recomputeMangaPopularity(db, mangaId, nowMs)
    decayUpdated++
    writes++
  }

  if (trendingUpdated > 0 || cooled > 0 || decayUpdated > 0) {
    await invalidateDiscoverCache()
    await invalidateCatalogSortKeys(['popular', 'trending'])
  }

  return { trendingUpdated, cooled, decayUpdated, truncated }
}
