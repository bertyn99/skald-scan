import {
  manga,
  mangaTranslations,
  type InsertManga,
  type Manga,
  type MangaTranslation
} from '@skald-scan/shared'
import { and, eq, inArray, isNull, type SQL } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

/** Admin catalog edit — never popularity, publish, or seed columns. */
export type MangaCatalogPatch = Partial<Pick<InsertManga,
  'title' | 'description' | 'coverUrl' | 'author' | 'artist' | 'tags' | 'status'
>>

export type MangaCreditsPatch = Partial<Pick<InsertManga,
  'description' | 'author' | 'artist' | 'updatedAt'
>>

export type MangaEditRow = Pick<Manga,
  | 'id'
  | 'title'
  | 'description'
  | 'coverUrl'
  | 'status'
  | 'mangaDexId'
  | 'author'
  | 'artist'
  | 'tags'
  | 'createdAt'
  | 'updatedAt'
>

export type MangaCreditsRow = Pick<Manga, 'id' | 'description' | 'author' | 'artist'>

export type MangaShelfRow = Pick<Manga, 'id' | 'title' | 'coverUrl' | 'status' | 'updatedAt'>

export type MangaTranslationFields = Pick<MangaTranslation, 'title' | 'description' | 'tags'>

export async function findMangaId(
  db: DrizzleD1Database,
  mangaId: string,
  extraWhere: SQL[] = []
): Promise<{ id: string } | null> {
  const row = await db.select({ id: manga.id })
    .from(manga)
    .where(and(eq(manga.id, mangaId), ...extraWhere))
    .get()
  return row ?? null
}

export async function findLiveMangaId(
  db: DrizzleD1Database,
  mangaId: string
): Promise<{ id: string } | null> {
  return findMangaId(db, mangaId, [isNull(manga.deletedAt)])
}

export async function listLiveMangaIds(db: DrizzleD1Database): Promise<string[]> {
  const rows = await db.select({ id: manga.id })
    .from(manga)
    .where(isNull(manga.deletedAt))
    .all()
  return rows.map(row => row.id)
}

export async function listLiveMangaIdsIn(
  db: DrizzleD1Database,
  mangaIds: string[]
): Promise<string[]> {
  if (mangaIds.length === 0) return []

  const rows = await db.select({ id: manga.id })
    .from(manga)
    .where(and(inArray(manga.id, mangaIds), isNull(manga.deletedAt)))
    .all()
  return rows.map(row => row.id)
}

export async function getMangaRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<{ id: string, deletedAt: Date | null } | null> {
  const row = await db.select({
    id: manga.id,
    deletedAt: manga.deletedAt
  })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row ?? null
}

export async function findMangaIdByMangaDexId(
  db: DrizzleD1Database,
  sourceMangaId: string
): Promise<string | null> {
  const row = await db.select({ id: manga.id })
    .from(manga)
    .where(eq(manga.mangaDexId, sourceMangaId))
    .get()
  return row?.id ?? null
}

export async function findMangaIdByCanonicalMatchKey(
  db: DrizzleD1Database,
  matchKey: string | null
): Promise<string | null> {
  if (!matchKey) {
    return null
  }

  const row = await db.select({ id: manga.id })
    .from(manga)
    .where(eq(manga.canonicalMatchKey, matchKey))
    .get()
  return row?.id ?? null
}

export async function listGuestCatalogMatchesByMatchKey(
  db: DrizzleD1Database,
  matchKey: string,
  extraWhere: SQL[],
  limit = 5
): Promise<Array<{ id: string, title: string }>> {
  return db.select({
    id: manga.id,
    title: manga.title
  })
    .from(manga)
    .where(and(eq(manga.canonicalMatchKey, matchKey), ...extraWhere))
    .limit(limit)
    .all()
}

export async function getMangaEditRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaEditRow | null> {
  const row = await db.select({
    id: manga.id,
    title: manga.title,
    description: manga.description,
    coverUrl: manga.coverUrl,
    status: manga.status,
    mangaDexId: manga.mangaDexId,
    author: manga.author,
    artist: manga.artist,
    tags: manga.tags,
    createdAt: manga.createdAt,
    updatedAt: manga.updatedAt
  })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row ?? null
}

export async function getMangaCoverUrl(
  db: DrizzleD1Database,
  mangaId: string
): Promise<string | null> {
  const row = await db.select({ coverUrl: manga.coverUrl })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()
  return row?.coverUrl ?? null
}

export async function getMangaCreditsRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaCreditsRow | null> {
  const row = await db.select({
    id: manga.id,
    description: manga.description,
    author: manga.author,
    artist: manga.artist
  })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()
  return row ?? null
}

export async function listMangaShelfRows(
  db: DrizzleD1Database,
  mangaIds: string[]
): Promise<MangaShelfRow[]> {
  if (mangaIds.length === 0) return []
  return db.select({
    id: manga.id,
    title: manga.title,
    coverUrl: manga.coverUrl,
    status: manga.status,
    updatedAt: manga.updatedAt
  })
    .from(manga)
    .where(inArray(manga.id, mangaIds))
    .all()
}

export async function getMangaTranslation(
  db: DrizzleD1Database,
  mangaId: string,
  language: string
): Promise<MangaTranslationFields | null> {
  const row = await db.select({
    title: mangaTranslations.title,
    description: mangaTranslations.description,
    tags: mangaTranslations.tags
  })
    .from(mangaTranslations)
    .where(and(
      eq(mangaTranslations.mangaId, mangaId),
      eq(mangaTranslations.language, language)
    ))
    .get()
  return row ?? null
}

export async function listMangaTranslationLanguages(
  db: DrizzleD1Database,
  mangaId: string
): Promise<string[]> {
  const rows = await db.select({ language: mangaTranslations.language })
    .from(mangaTranslations)
    .where(eq(mangaTranslations.mangaId, mangaId))
    .all()
  return rows.map(row => row.language).filter((lang): lang is string => Boolean(lang))
}

export async function listTranslationDescriptions(
  db: DrizzleD1Database,
  mangaId: string
): Promise<Array<Pick<MangaTranslation, 'description'>>> {
  return db.select({ description: mangaTranslations.description })
    .from(mangaTranslations)
    .where(eq(mangaTranslations.mangaId, mangaId))
    .all()
}

export async function insertManga(
  db: DrizzleD1Database,
  values: InsertManga
): Promise<void> {
  await db.insert(manga).values(values).run()
}

export async function updateMangaCoverUrl(
  db: DrizzleD1Database,
  mangaId: string,
  coverUrl: string
): Promise<void> {
  await db.update(manga).set({ coverUrl }).where(eq(manga.id, mangaId))
}

export async function updateMangaCatalogFields(
  db: DrizzleD1Database,
  mangaId: string,
  patch: MangaCatalogPatch
): Promise<void> {
  await db.update(manga).set(patch).where(eq(manga.id, mangaId))
}

export async function updateLiveMangaCredits(
  db: DrizzleD1Database,
  mangaId: string,
  patch: MangaCreditsPatch
): Promise<void> {
  await db.update(manga)
    .set(patch)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
}

export async function softDeleteManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<{ success: boolean }> {
  return db.update(manga)
    .set({ deletedAt: new Date() })
    .where(eq(manga.id, mangaId))
    .run()
}

export async function softDeleteMangaIds(
  db: DrizzleD1Database,
  mangaIds: string[]
): Promise<void> {
  if (mangaIds.length === 0) return
  await db.update(manga)
    .set({ deletedAt: new Date() })
    .where(inArray(manga.id, mangaIds))
}
