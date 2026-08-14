import {
  manga,
  mangaSources,
  type InsertManga,
  type Manga
} from '@skald-scan/shared'
import { and, eq, isNull, sql } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export type PopularityRecomputeRow = Pick<Manga,
  | 'id'
  | 'deletedAt'
  | 'sourceSeedScore'
  | 'sourceSeedOverride'
  | 'sourceSeedSetAt'
  | 'popularityHidden'
  | 'popularityBoostFactor'
  | 'popularityBoostUntil'
>

export type AdminPopularityRow = Pick<Manga,
  | 'id'
  | 'likeCount'
  | 'libraryCount'
  | 'likeLibraryOverlapCount'
  | 'popularityScore'
  | 'trendingScore'
  | 'sourceSeedScore'
  | 'sourceSeedOverride'
  | 'popularityHidden'
  | 'popularityBoostFactor'
  | 'popularityBoostUntil'
  | 'scoresUpdatedAt'
>

export type MangaScoreUpdate = Pick<InsertManga,
  | 'likeCount'
  | 'libraryCount'
  | 'likeLibraryOverlapCount'
  | 'popularityScore'
  | 'trendingScore'
  | 'scoresUpdatedAt'
>

/** Patchable manga columns — never allow PK writes through this helper. */
export type MangaFieldPatch = Omit<Partial<InsertManga>, 'id'>

export type SourceSeedMergeRow = Pick<Manga, 'sourceSeedScore' | 'sourceSeedOverride' | 'sourceSeedSetAt'>
export type OwnerSeedMergeRow = Pick<Manga, 'sourceSeedScore' | 'sourceSeedOverride'>

export async function getPopularityRecomputeRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<PopularityRecomputeRow | null> {
  const row = await db.select({
    id: manga.id,
    deletedAt: manga.deletedAt,
    sourceSeedScore: manga.sourceSeedScore,
    sourceSeedOverride: manga.sourceSeedOverride,
    sourceSeedSetAt: manga.sourceSeedSetAt,
    popularityHidden: manga.popularityHidden,
    popularityBoostFactor: manga.popularityBoostFactor,
    popularityBoostUntil: manga.popularityBoostUntil
  })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row ?? null
}

export async function getAdminPopularityRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<AdminPopularityRow | null> {
  const row = await db.select({
    id: manga.id,
    likeCount: manga.likeCount,
    libraryCount: manga.libraryCount,
    likeLibraryOverlapCount: manga.likeLibraryOverlapCount,
    popularityScore: manga.popularityScore,
    trendingScore: manga.trendingScore,
    sourceSeedScore: manga.sourceSeedScore,
    sourceSeedOverride: manga.sourceSeedOverride,
    popularityHidden: manga.popularityHidden,
    popularityBoostFactor: manga.popularityBoostFactor,
    popularityBoostUntil: manga.popularityBoostUntil,
    scoresUpdatedAt: manga.scoresUpdatedAt
  })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row ?? null
}

export async function getMangaRowById(
  db: DrizzleD1Database,
  mangaId: string
): Promise<Manga | null> {
  const row = await db.select().from(manga).where(eq(manga.id, mangaId)).get()
  return row ?? null
}

export async function updatePopularityScores(
  db: DrizzleD1Database,
  mangaId: string,
  values: MangaScoreUpdate
): Promise<void> {
  await db.update(manga)
    .set(values)
    .where(eq(manga.id, mangaId))
}

export async function updateTrendingScore(
  db: DrizzleD1Database,
  mangaId: string,
  trendingScore: number,
  scoresUpdatedAt: Date
): Promise<void> {
  await db.update(manga)
    .set({ trendingScore, scoresUpdatedAt })
    .where(eq(manga.id, mangaId))
}

export async function listStaleTrendingMangaIds(
  db: DrizzleD1Database,
  activeIds: string[],
  limit: number
): Promise<string[]> {
  const rows = await db.select({ id: manga.id })
    .from(manga)
    .where(and(
      isNull(manga.deletedAt),
      sql`${manga.trendingScore} != 0`,
      activeIds.length > 0
        ? sql`${manga.id} NOT IN (${sql.join(activeIds.map(id => sql`${id}`), sql`, `)})`
        : sql`1=1`
    ))
    .limit(limit)
    .all()
  return rows.map(r => r.id)
}

export async function listPopularityDecayCandidateIds(
  db: DrizzleD1Database,
  nowMs: number,
  limit: number
): Promise<string[]> {
  const rows = await db.select({ id: manga.id })
    .from(manga)
    .where(and(
      isNull(manga.deletedAt),
      sql`(
        ${manga.sourceSeedScore} > 0
        OR ${manga.sourceSeedOverride} IS NOT NULL
        OR (${manga.popularityBoostUntil} IS NOT NULL AND ${manga.popularityBoostUntil} <= ${nowMs})
      )`
    ))
    .limit(limit)
    .all()
  return rows.map(r => r.id)
}

export async function updateMangaFields(
  db: DrizzleD1Database,
  mangaId: string,
  updates: MangaFieldPatch
): Promise<void> {
  await db.update(manga).set(updates).where(eq(manga.id, mangaId))
}

export async function getSourceSeedRowsForMerge(
  db: DrizzleD1Database,
  stubMangaId: string,
  ownerMangaId: string
): Promise<{ stubRow: SourceSeedMergeRow | null, ownerRow: OwnerSeedMergeRow | null }> {
  const [stubRow, ownerRow] = await Promise.all([
    db.select({
      sourceSeedScore: manga.sourceSeedScore,
      sourceSeedOverride: manga.sourceSeedOverride,
      sourceSeedSetAt: manga.sourceSeedSetAt
    })
      .from(manga)
      .where(eq(manga.id, stubMangaId))
      .get(),
    db.select({
      sourceSeedScore: manga.sourceSeedScore,
      sourceSeedOverride: manga.sourceSeedOverride
    })
      .from(manga)
      .where(eq(manga.id, ownerMangaId))
      .get()
  ])
  return {
    stubRow: stubRow ?? null,
    ownerRow: ownerRow ?? null
  }
}

export async function getUnseededMangaRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<Pick<Manga, 'id' | 'sourceSeedScore' | 'deletedAt'> | null> {
  const row = await db.select({
    id: manga.id,
    sourceSeedScore: manga.sourceSeedScore,
    deletedAt: manga.deletedAt
  })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()
  return row ?? null
}

export type UnseededMangaSourceRow = {
  mangaId: string
  sourceId: string
  sourceMangaId: string
}

export async function listUnseededMangaSources(
  db: DrizzleD1Database,
  limit: number,
  offset: number
): Promise<UnseededMangaSourceRow[]> {
  return db.select({
    mangaId: manga.id,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(manga)
    .innerJoin(mangaSources, eq(mangaSources.mangaId, manga.id))
    .where(and(
      isNull(manga.deletedAt),
      eq(manga.sourceSeedScore, 0)
    ))
    .limit(limit)
    .offset(offset)
    .all()
}
