import {
  manga,
  mangaSources,
  type InsertMangaSourceEntry,
  type MangaSourceEntry
} from '@skald-scan/shared'
import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle.ts'

export type MangaSourceFieldPatch = Omit<Partial<InsertMangaSourceEntry>, 'id'>

export type MangaSourceSummaryRow = Pick<MangaSourceEntry,
  'id' | 'sourceId' | 'sourceMangaId' | 'syncPriority' | 'syncStatus' | 'lastSyncedAt' | 'lastError'
>

export type MangaSourceAdminRow = Pick<MangaSourceEntry,
  | 'id'
  | 'sourceId'
  | 'sourceMangaId'
  | 'sourceUrl'
  | 'originalTitle'
  | 'syncPriority'
  | 'autoSyncEnabled'
  | 'syncStatus'
  | 'lastSyncedAt'
  | 'lastError'
  | 'remoteChapterCount'
  | 'languages'
  | 'lastMetadataRefreshAt'
>

export type SourceHealthRow = Pick<MangaSourceEntry,
  'sourceId' | 'syncPriority' | 'autoSyncEnabled' | 'syncStatus' | 'lastError' | 'lastSyncedAt'
>

export type SourceSyncRow = Pick<MangaSourceEntry,
  'id' | 'sourceId' | 'sourceMangaId' | 'mangaId' | 'syncStatus'
>

export type SourcePriorityRow = Pick<MangaSourceEntry, 'id' | 'syncPriority'>

/**
 * Canonical source row for a manga, with syncPriority-aware fallback.
 *
 * 1. Try the row with the lowest non-null syncPriority.
 * 2. If none, fall back to the most recently synced source row.
 * 3. Returns null when no source row exists for this manga at all.
 */
export async function getPrimarySourceRow(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaSourceEntry | null> {
  const primary = await db.select()
    .from(mangaSources)
    .where(and(
      eq(mangaSources.mangaId, mangaId),
      isNotNull(mangaSources.syncPriority)
    ))
    .orderBy(asc(mangaSources.syncPriority))
    .limit(1)
    .get()

  if (primary) return primary

  const fallback = await db.select()
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(desc(mangaSources.lastSyncedAt))
    .limit(1)
    .get()

  return fallback ?? null
}

export async function findLinkedSourceRow(
  db: DrizzleD1Database,
  mangaId: string,
  sourceId: string
): Promise<Pick<MangaSourceEntry, 'id' | 'sourceMangaId'> | null> {
  const row = await db.select({
    id: mangaSources.id,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(mangaSources)
    .where(and(eq(mangaSources.mangaId, mangaId), eq(mangaSources.sourceId, sourceId)))
    .get()
  return row ?? null
}

export async function findSourceRowOnManga(
  db: DrizzleD1Database,
  mangaId: string,
  sourceId: string
): Promise<{ id: string } | null> {
  const row = await findLinkedSourceRow(db, mangaId, sourceId)
  return row ? { id: row.id } : null
}

export async function findSourceRowByProviderId(
  db: DrizzleD1Database,
  sourceId: string,
  sourceMangaId: string
): Promise<{ mangaId: string } | null> {
  const row = await db.select({ mangaId: mangaSources.mangaId })
    .from(mangaSources)
    .where(and(
      eq(mangaSources.sourceId, sourceId),
      eq(mangaSources.sourceMangaId, sourceMangaId)
    ))
    .get()
  return row ?? null
}

export async function listMangaSourceSummaries(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaSourceSummaryRow[]> {
  return db.select({
    id: mangaSources.id,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId,
    syncPriority: mangaSources.syncPriority,
    syncStatus: mangaSources.syncStatus,
    lastSyncedAt: mangaSources.lastSyncedAt,
    lastError: mangaSources.lastError
  })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .all()
}

export async function listMangaSourceAdminRows(
  db: DrizzleD1Database,
  mangaId: string
): Promise<MangaSourceAdminRow[]> {
  return db.select({
    id: mangaSources.id,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId,
    sourceUrl: mangaSources.sourceUrl,
    originalTitle: mangaSources.originalTitle,
    syncPriority: mangaSources.syncPriority,
    autoSyncEnabled: mangaSources.autoSyncEnabled,
    syncStatus: mangaSources.syncStatus,
    lastSyncedAt: mangaSources.lastSyncedAt,
    lastError: mangaSources.lastError,
    remoteChapterCount: mangaSources.remoteChapterCount,
    languages: mangaSources.languages,
    lastMetadataRefreshAt: mangaSources.lastMetadataRefreshAt
  })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(asc(mangaSources.syncPriority))
    .all()
}

export async function findSourceRowForManga(
  db: DrizzleD1Database,
  mangaId: string,
  sourceRowId: string
): Promise<{ id: string } | null> {
  const row = await db.select({ id: mangaSources.id })
    .from(mangaSources)
    .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    .get()
  return row ?? null
}

export async function findSourceSyncRow(
  db: DrizzleD1Database,
  mangaId: string,
  sourceRowId: string
): Promise<SourceSyncRow | null> {
  const row = await db.select({
    id: mangaSources.id,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId,
    mangaId: mangaSources.mangaId,
    syncStatus: mangaSources.syncStatus
  })
    .from(mangaSources)
    .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    .get()
  return row ?? null
}

export async function listSourcePrioritiesForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<SourcePriorityRow[]> {
  return db.select({ id: mangaSources.id, syncPriority: mangaSources.syncPriority })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(asc(mangaSources.syncPriority))
    .all()
}

export async function updateSourceRowById(
  db: DrizzleD1Database,
  sourceRowId: string,
  patch: MangaSourceFieldPatch,
  mangaId?: string
): Promise<void> {
  const whereClause = mangaId
    ? and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId))
    : eq(mangaSources.id, sourceRowId)
  await db.update(mangaSources).set(patch).where(whereClause)
}

export type MangaSourceRef =
  | { sourceRowId: string }
  | { sourceRowIds: string[] }
  | { mangaId: string, sourceId: string }

export async function applyMangaSourcePatch(
  db: DrizzleD1Database,
  ref: MangaSourceRef,
  patch: MangaSourceFieldPatch
): Promise<void> {
  if ('sourceRowIds' in ref) {
    if (ref.sourceRowIds.length === 0) return
    await db.update(mangaSources)
      .set(patch)
      .where(inArray(mangaSources.id, ref.sourceRowIds))
    return
  }

  if ('sourceRowId' in ref) {
    await updateSourceRowById(db, ref.sourceRowId, patch)
    return
  }

  if ('mangaId' in ref) {
    await db.update(mangaSources)
      .set(patch)
      .where(and(
        eq(mangaSources.mangaId, ref.mangaId),
        eq(mangaSources.sourceId, ref.sourceId)
      ))
    return
  }

  const _exhaustive: never = ref
  throw new Error(`Unhandled manga source ref: ${JSON.stringify(_exhaustive)}`)
}

export async function findHighestPrioritySourceId(
  db: DrizzleD1Database,
  mangaId: string
): Promise<{ sourceId: string } | null> {
  const row = await db.select({ sourceId: mangaSources.sourceId })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(asc(mangaSources.syncPriority))
    .get()
  return row ?? null
}

export async function findHighestPrioritySourceIds(
  db: DrizzleD1Database,
  mangaId: string
): Promise<Pick<MangaSourceEntry, 'sourceId' | 'sourceMangaId'> | null> {
  const row = await db.select({
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(asc(mangaSources.syncPriority))
    .get()
  return row ?? null
}

export async function listHealthSourceRows(
  db: DrizzleD1Database,
  limit: number
): Promise<SourceHealthRow[]> {
  return db.select({
    sourceId: mangaSources.sourceId,
    syncPriority: mangaSources.syncPriority,
    autoSyncEnabled: mangaSources.autoSyncEnabled,
    syncStatus: mangaSources.syncStatus,
    lastError: mangaSources.lastError,
    lastSyncedAt: mangaSources.lastSyncedAt
  })
    .from(mangaSources)
    .innerJoin(manga, eq(mangaSources.mangaId, manga.id))
    .where(isNull(manga.deletedAt))
    .limit(limit)
    .all()
}

export async function findLatestSourceSyncedAt(
  db: DrizzleD1Database
): Promise<Date | number | null> {
  const row = await db.select({ lastSyncedAt: mangaSources.lastSyncedAt })
    .from(mangaSources)
    .orderBy(desc(mangaSources.lastSyncedAt))
    .limit(1)
    .get()
  return row?.lastSyncedAt ?? null
}
