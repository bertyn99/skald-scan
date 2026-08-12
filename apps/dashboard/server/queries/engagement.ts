import type { BatchItem } from 'drizzle-orm/batch'
import {
  collectionManga,
  collections,
  CollectionKind,
  manga,
  mangaLikes,
  type CollectionManga,
  type InsertCollectionManga,
  type InsertMangaLike,
  type Manga,
  type MangaLike
} from '@skald-scan/shared'
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

const libraryFilter = sql`(${collections.kind} = ${CollectionKind.Library} OR lower(${collections.name}) = 'library')`

export type EngageableMangaRow = Pick<Manga, 'id' | 'published' | 'mergedIntoId' | 'deletedAt'>

export async function getEngageableMangaRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<EngageableMangaRow | null> {
  const row = await db.select({
    id: manga.id,
    published: manga.published,
    mergedIntoId: manga.mergedIntoId,
    deletedAt: manga.deletedAt
  })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()
  return row ?? null
}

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

/** Recount lifetime likes/library/overlap in one D1 batch. */
export async function countEngagementCounters(
  db: DrizzleD1Database,
  mangaId: string
): Promise<EngagementCounters> {
  const [likeRow, libraryRow, overlapRow] = await db.batch([
    db.select({ count: sql<number>`count(*)` })
      .from(mangaLikes)
      .where(eq(mangaLikes.mangaId, mangaId)),
    db.select({ count: sql<number>`count(*)` })
      .from(collectionManga)
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(eq(collectionManga.mangaId, mangaId), libraryFilter)),
    db.select({ count: sql<number>`count(distinct ${mangaLikes.userId})` })
      .from(mangaLikes)
      .innerJoin(collectionManga, eq(collectionManga.mangaId, mangaLikes.mangaId))
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(
        eq(mangaLikes.mangaId, mangaId),
        libraryFilter,
        eq(collections.userId, mangaLikes.userId)
      ))
  ] as unknown as [BatchItem<'sqlite'>, BatchItem<'sqlite'>, BatchItem<'sqlite'>])

  return {
    likes: countFromBatchRow((likeRow as { count: number }[])?.[0]),
    libraryCount: countFromBatchRow((libraryRow as { count: number }[])?.[0]),
    overlap: countFromBatchRow((overlapRow as { count: number }[])?.[0])
  }
}

/** Recount 7-day trending inputs in one D1 batch. */
export async function countTrending7dForManga(
  db: DrizzleD1Database,
  mangaId: string,
  nowMs: number
): Promise<EngagementCounters> {
  const cutoff = new Date(nowMs - 7 * 86_400_000)

  const [likeRow, libraryRow, overlapRow] = await db.batch([
    db.select({ count: sql<number>`count(*)` })
      .from(mangaLikes)
      .where(and(eq(mangaLikes.mangaId, mangaId), gt(mangaLikes.createdAt, cutoff))),
    db.select({ count: sql<number>`count(*)` })
      .from(collectionManga)
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(
        eq(collectionManga.mangaId, mangaId),
        gt(collectionManga.addedAt, cutoff),
        libraryFilter
      )),
    db.select({ count: sql<number>`count(distinct ${mangaLikes.userId})` })
      .from(mangaLikes)
      .innerJoin(collectionManga, eq(collectionManga.mangaId, mangaLikes.mangaId))
      .innerJoin(collections, eq(collections.id, collectionManga.collectionId))
      .where(and(
        eq(mangaLikes.mangaId, mangaId),
        gt(mangaLikes.createdAt, cutoff),
        libraryFilter,
        eq(collections.userId, mangaLikes.userId)
      ))
  ] as unknown as [BatchItem<'sqlite'>, BatchItem<'sqlite'>, BatchItem<'sqlite'>])

  return {
    likes: countFromBatchRow((likeRow as { count: number }[])?.[0]),
    libraryCount: countFromBatchRow((libraryRow as { count: number }[])?.[0]),
    overlap: countFromBatchRow((overlapRow as { count: number }[])?.[0])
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
      libraryFilter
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
      libraryFilter
    ))
    .groupBy(mangaLikes.mangaId)
    .all()

  return rows.map(row => ({
    mangaId: row.mangaId,
    count: Number(row.count)
  }))
}
