import {
  collectionManga,
  collections,
  manga,
  mangaLikes,
  type CollectionManga,
  type InsertCollectionManga,
  type InsertMangaLike,
  type MangaLike
} from '@skald-scan/shared'
import { and, eq, gt, inArray, sql } from 'drizzle-orm'

import { libraryCollectionFilter } from './library'
import type { DrizzleD1Database } from '../utils/drizzle'

export async function getUserLikeRow(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
): Promise<MangaLike | null> {
  const row = await db.select()
    .from(mangaLikes)
    .where(and(eq(mangaLikes.userId, userId), eq(mangaLikes.mangaId, mangaId)))
    .get()
  return row ?? null
}

export async function listUserLikesForMangaIds(
  db: DrizzleD1Database,
  userId: string,
  mangaIds: string[]
): Promise<Array<Pick<MangaLike, 'mangaId'>>> {
  if (mangaIds.length === 0) return []
  return db.select({ mangaId: mangaLikes.mangaId })
    .from(mangaLikes)
    .where(and(
      eq(mangaLikes.userId, userId),
      inArray(mangaLikes.mangaId, mangaIds)
    ))
    .all()
}

export async function insertUserLike(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string,
  createdAt = new Date()
): Promise<void> {
  await db.insert(mangaLikes).values({ userId, mangaId, createdAt })
}

export async function deleteUserLike(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
): Promise<void> {
  await db.delete(mangaLikes)
    .where(and(eq(mangaLikes.userId, userId), eq(mangaLikes.mangaId, mangaId)))
}

export async function getMangaLikeCount(
  db: DrizzleD1Database,
  mangaId: string
): Promise<number> {
  const row = await db.select({ likeCount: manga.likeCount })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row?.likeCount ?? 0
}

export async function listLikesForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaLike[]> {
  return db.select()
    .from(mangaLikes)
    .where(eq(mangaLikes.mangaId, mangaId))
    .all()
}

export async function insertLikeIgnoreConflict(
  db: DrizzleD1Database,
  values: Pick<InsertMangaLike, 'userId' | 'mangaId' | 'createdAt'>
): Promise<void> {
  await db.insert(mangaLikes)
    .values(values)
    .onConflictDoNothing()
}

export async function deleteLikesForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<void> {
  await db.delete(mangaLikes).where(eq(mangaLikes.mangaId, mangaId))
}

export type CollectionLinkRow = Pick<CollectionManga, 'collectionId' | 'addedAt'>

export async function listCollectionLinksForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<CollectionLinkRow[]> {
  return db.select({
    collectionId: collectionManga.collectionId,
    addedAt: collectionManga.addedAt
  })
    .from(collectionManga)
    .where(eq(collectionManga.mangaId, mangaId))
    .all()
}

export async function insertCollectionLinkIgnoreConflict(
  db: DrizzleD1Database,
  values: Pick<InsertCollectionManga, 'collectionId' | 'mangaId' | 'addedAt'>
): Promise<void> {
  await db.insert(collectionManga)
    .values(values)
    .onConflictDoNothing()
}

export async function deleteCollectionLinksForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<void> {
  await db.delete(collectionManga).where(eq(collectionManga.mangaId, mangaId))
}

export type EngagementCounters = {
  likes: number
  libraryCount: number
  overlap: number
}

function countFromBatchRow(row: { count: number } | undefined): number {
  return Number(row?.count ?? 0)
}

/** Recount lifetime likes/library/overlap (parallel selects; avoid D1 batch quirks). */
export async function countEngagementCounters(
  db: DrizzleD1Database,
  mangaId: string
): Promise<EngagementCounters> {
  const [likeRow, libraryRow, overlapRow] = await Promise.all([
    db.select({ count: sql<number>`count(*)` })
      .from(mangaLikes)
      .where(eq(mangaLikes.mangaId, mangaId))
      .get(),
    db.select({ count: sql<number>`count(*)` })
      .from(collectionManga)
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(eq(collectionManga.mangaId, mangaId), libraryCollectionFilter()))
      .get(),
    db.select({ count: sql<number>`count(distinct ${mangaLikes.userId})` })
      .from(mangaLikes)
      .innerJoin(collectionManga, eq(collectionManga.mangaId, mangaLikes.mangaId))
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(
        eq(mangaLikes.mangaId, mangaId),
        libraryCollectionFilter(),
        eq(collections.userId, mangaLikes.userId)
      ))
      .get()
  ])

  return {
    likes: countFromBatchRow(likeRow ?? undefined),
    libraryCount: countFromBatchRow(libraryRow ?? undefined),
    overlap: countFromBatchRow(overlapRow ?? undefined)
  }
}

/** Recount 7-day trending inputs (parallel selects; avoid D1 batch quirks). */
export async function countTrending7dForManga(
  db: DrizzleD1Database,
  mangaId: string,
  nowMs: number
): Promise<EngagementCounters> {
  const cutoff = new Date(nowMs - 7 * 86_400_000)

  const [likeRow, libraryRow, overlapRow] = await Promise.all([
    db.select({ count: sql<number>`count(*)` })
      .from(mangaLikes)
      .where(and(eq(mangaLikes.mangaId, mangaId), gt(mangaLikes.createdAt, cutoff)))
      .get(),
    db.select({ count: sql<number>`count(*)` })
      .from(collectionManga)
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(
        eq(collectionManga.mangaId, mangaId),
        gt(collectionManga.addedAt, cutoff),
        libraryCollectionFilter()
      ))
      .get(),
    db.select({ count: sql<number>`count(distinct ${mangaLikes.userId})` })
      .from(mangaLikes)
      .innerJoin(collectionManga, eq(collectionManga.mangaId, mangaLikes.mangaId))
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(
        eq(mangaLikes.mangaId, mangaId),
        gt(mangaLikes.createdAt, cutoff),
        libraryCollectionFilter(),
        eq(collections.userId, mangaLikes.userId)
      ))
      .get()
  ])

  return {
    likes: countFromBatchRow(likeRow ?? undefined),
    libraryCount: countFromBatchRow(libraryRow ?? undefined),
    overlap: countFromBatchRow(overlapRow ?? undefined)
  }
}

export type Trending7dAggregate = {
  mangaId: string
  count: number
}

export async function listLikes7dByManga(
  db: DrizzleD1Database,
  cutoffMs: number
): Promise<Trending7dAggregate[]> {
  const rows = await db.select({
    mangaId: mangaLikes.mangaId,
    count: sql<number>`count(*)`
  })
    .from(mangaLikes)
    .where(gt(mangaLikes.createdAt, new Date(cutoffMs)))
    .groupBy(mangaLikes.mangaId)
    .all()

  return rows.map(row => ({
    mangaId: row.mangaId,
    count: Number(row.count)
  }))
}

export async function listLibraryAdds7dByManga(
  db: DrizzleD1Database,
  cutoffMs: number
): Promise<Trending7dAggregate[]> {
  const rows = await db.select({
    mangaId: collectionManga.mangaId,
    count: sql<number>`count(*)`
  })
    .from(collectionManga)
    .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
    .where(and(
      gt(collectionManga.addedAt, new Date(cutoffMs)),
      libraryCollectionFilter()
    ))
    .groupBy(collectionManga.mangaId)
    .all()

  return rows.map(row => ({
    mangaId: row.mangaId,
    count: Number(row.count)
  }))
}

export async function listOverlap7dByManga(
  db: DrizzleD1Database,
  cutoffMs: number
): Promise<Trending7dAggregate[]> {
  const rows = await db.select({
    mangaId: mangaLikes.mangaId,
    count: sql<number>`count(distinct ${mangaLikes.userId})`
  })
    .from(mangaLikes)
    .innerJoin(collectionManga, eq(collectionManga.mangaId, mangaLikes.mangaId))
    .innerJoin(collections, and(
      eq(collections.id, collectionManga.collectionId),
      eq(collections.userId, mangaLikes.userId)
    ))
    .where(and(
      gt(mangaLikes.createdAt, new Date(cutoffMs)),
      libraryCollectionFilter()
    ))
    .groupBy(mangaLikes.mangaId)
    .all()

  return rows.map(row => ({
    mangaId: row.mangaId,
    count: Number(row.count)
  }))
}
