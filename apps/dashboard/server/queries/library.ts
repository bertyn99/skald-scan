import {
  chapters,
  collectionManga,
  collections,
  CollectionKind,
  LIBRARY_COLLECTION_NAME,
  manga,
  mangaTranslations,
  type Collection,
  type InsertCollection,
  type Manga
} from '@skald-scan/shared'
import { and, asc, count, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm'

import type { CatalogListSort } from '../utils/catalog-list'
import type { DrizzleD1Database } from '../utils/drizzle'

export type UserCollectionRow = Pick<Collection, 'id' | 'name' | 'description' | 'createdAt'>

export type CollectionMangaRow = Pick<Manga, 'id' | 'title' | 'coverUrl' | 'status'>

export type LibraryListRow = {
  id: string
  title: string
  coverUrl: string | null
  status: string
  updatedAt: Date | number | null
  chapterCount: number
  total: number | null
}

function resolvedTitle() {
  return sql<string>`coalesce(${mangaTranslations.title}, ${manga.title})`.as('resolved_title')
}

function myLibraryOrderBy(
  sort: CatalogListSort,
  title: ReturnType<typeof resolvedTitle>
): SQL[] {
  switch (sort) {
    case 'title_asc':
      return [asc(title), asc(manga.title), asc(manga.id)]
    case 'title_desc':
      return [desc(title), desc(manga.title), desc(manga.id)]
    case 'updated':
      return [desc(sql`max(${collectionManga.addedAt})`), desc(manga.updatedAt)]
    case 'popular':
      return [desc(manga.popularityScore), asc(manga.id)]
    case 'trending':
      return [desc(manga.trendingScore), asc(manga.id)]
    default: {
      const _exhaustive: never = sort
      return _exhaustive
    }
  }
}

export async function ensureUserLibraryCollection(
  db: DrizzleD1Database,
  userId: string
): Promise<string> {
  const existing = await db.select({ id: collections.id })
    .from(collections)
    .where(and(
      eq(collections.userId, userId),
      or(
        eq(collections.kind, CollectionKind.Library),
        eq(collections.name, LIBRARY_COLLECTION_NAME)
      )
    ))
    .get()

  if (existing) {
    return existing.id
  }

  const id = crypto.randomUUID()
  await db.insert(collections).values({
    id,
    userId,
    name: LIBRARY_COLLECTION_NAME,
    kind: CollectionKind.Library,
    description: 'Manga you saved to your Library'
  })

  return id
}

export async function findLibraryMembership(
  db: DrizzleD1Database,
  collectionId: string,
  mangaId: string
): Promise<boolean> {
  const row = await db.select({ mangaId: collectionManga.mangaId })
    .from(collectionManga)
    .where(and(
      eq(collectionManga.collectionId, collectionId),
      eq(collectionManga.mangaId, mangaId)
    ))
    .get()
  return Boolean(row)
}

export async function addMangaToCollection(
  db: DrizzleD1Database,
  collectionId: string,
  mangaId: string
): Promise<void> {
  await db.insert(collectionManga).values({
    collectionId,
    mangaId
  }).onConflictDoNothing()
}

export async function removeMangaFromCollection(
  db: DrizzleD1Database,
  collectionId: string,
  mangaId: string
): Promise<void> {
  await db.delete(collectionManga)
    .where(and(
      eq(collectionManga.collectionId, collectionId),
      eq(collectionManga.mangaId, mangaId)
    ))
}

export async function listUserLibraryManga(
  db: DrizzleD1Database,
  collectionId: string,
  lang: string,
  sort: CatalogListSort
): Promise<LibraryListRow[]> {
  const title = resolvedTitle()
  const rows = await db.select({
    id: manga.id,
    title,
    coverUrl: manga.coverUrl,
    status: manga.status,
    updatedAt: manga.updatedAt,
    chapterCount: count(chapters.id),
    total: sql<number>`count(*) OVER ()`.as('total')
  })
    .from(collectionManga)
    .innerJoin(manga, eq(collectionManga.mangaId, manga.id))
    .leftJoin(mangaTranslations, and(
      eq(mangaTranslations.mangaId, manga.id),
      eq(mangaTranslations.language, lang)
    ))
    .leftJoin(chapters, eq(chapters.mangaId, manga.id))
    .where(and(
      eq(collectionManga.collectionId, collectionId),
      isNull(manga.deletedAt)
    ))
    .groupBy(manga.id)
    .orderBy(...myLibraryOrderBy(sort, title))
    .all()

  return rows.map(row => ({
    id: row.id,
    title: row.title,
    coverUrl: row.coverUrl,
    status: row.status,
    updatedAt: row.updatedAt,
    chapterCount: Number(row.chapterCount) || 0,
    total: row.total
  }))
}

export async function listUserCollections(
  db: DrizzleD1Database,
  userId: string
): Promise<UserCollectionRow[]> {
  return db.select({
    id: collections.id,
    name: collections.name,
    description: collections.description,
    createdAt: collections.createdAt
  })
    .from(collections)
    .where(eq(collections.userId, userId))
    .all()
}

export async function findUserCollection(
  db: DrizzleD1Database,
  collectionId: string,
  userId: string
): Promise<{ id: string } | null> {
  const row = await db.select({ id: collections.id })
    .from(collections)
    .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)))
    .get()
  return row ?? null
}

export async function listCollectionMangaRows(
  db: DrizzleD1Database,
  collectionId: string
): Promise<CollectionMangaRow[]> {
  return db.select({
    id: manga.id,
    title: manga.title,
    coverUrl: manga.coverUrl,
    status: manga.status
  })
    .from(collectionManga)
    .innerJoin(manga, eq(collectionManga.mangaId, manga.id))
    .where(and(
      eq(collectionManga.collectionId, collectionId),
      isNull(manga.deletedAt)
    ))
    .all()
}

export async function insertCollection(
  db: DrizzleD1Database,
  values: Pick<InsertCollection, 'id' | 'userId' | 'name' | 'description'>
): Promise<void> {
  await db.insert(collections).values(values)
}
