import { ChapterStatus, chapters, manga, pages } from '@skald-scan/shared'
import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { type D1Binding, useDrizzle } from './drizzle.ts'
import { log } from './logger.ts'
import { pageVariantR2Keys } from './page-r2-keys.ts'
import type { StorageBucketBinding } from './storage.ts'

/** R2 Workers API: one `delete(keys[])` is a single subrequest, max 1000 keys. */
const R2_DELETE_BATCH = 1000
const CHAPTER_ID_CHUNK = 90

function expandR2KeysWithVariants(baseKeys: string[]): string[] {
  const keys = new Set<string>()
  for (const baseKey of baseKeys) {
    keys.add(baseKey)
    for (const variantKey of pageVariantR2Keys(baseKey)) {
      keys.add(variantKey)
    }
  }
  return [...keys]
}

async function deleteR2Keys(
  storage: StorageBucketBinding,
  keys: string[]
): Promise<void> {
  if (keys.length === 0) {
    return
  }
  if (!storage.delete) {
    log.warn({
      action: 'r2-delete-unavailable',
      message: 'STORAGE.delete unavailable; R2 objects orphaned',
      count: keys.length
    })
    return
  }

  for (let i = 0; i < keys.length; i += R2_DELETE_BATCH) {
    const batch = keys.slice(i, i + R2_DELETE_BATCH)
    await storage.delete(batch).catch((err) => {
      log.warn({
        action: 'r2-delete-failed',
        message: 'R2 delete failed',
        count: batch.length,
        error: String(err)
      })
    })
  }
}

// Reclaims R2 objects + hard-deletes page rows for chapters being soft-deleted.
// Cascade FK only fires on chapter HARD delete, so callers that mark chapters
// Unavailable (status update) must invoke this to avoid orphaned storage.
// Skips pages whose r2_key is NULL (legacy external-URL pages).
// Both the SELECT and DELETE chunk against D1's 100-param-per-statement cap
// (a takedown on a long-running series can soft-delete 100+ chapters at once).
export const purgeChapterStorage = async (
  env: { STORAGE: StorageBucketBinding, DB: D1Binding },
  chapterIds: string[]
): Promise<void> => {
  if (chapterIds.length === 0) return
  const db = useDrizzle(env.DB)

  const keysToDelete: string[] = []
  for (let i = 0; i < chapterIds.length; i += CHAPTER_ID_CHUNK) {
    const chunk = chapterIds.slice(i, i + CHAPTER_ID_CHUNK)
    const rows = await db.select({ r2Key: pages.r2Key })
      .from(pages)
      .where(inArray(pages.chapterId, chunk))
      .all()
    for (const row of rows) {
      if (typeof row.r2Key === 'string' && row.r2Key.length > 0) {
        keysToDelete.push(row.r2Key)
      }
    }
  }

  await deleteR2Keys(env.STORAGE, expandR2KeysWithVariants(keysToDelete))

  for (let i = 0; i < chapterIds.length; i += CHAPTER_ID_CHUNK) {
    const chunk = chapterIds.slice(i, i + CHAPTER_ID_CHUNK)
    await db.delete(pages).where(inArray(pages.chapterId, chunk))
  }
}

/** Alias used by download/extract failure paths — same implementation. */
export const purgeChapterPartialPages = purgeChapterStorage

/**
 * Delete known R2 page base keys (plus generated variants) without touching DB.
 * Used when uploads succeeded but page rows were never inserted.
 */
export const purgeR2BaseKeys = async (
  env: { STORAGE: StorageBucketBinding },
  baseKeys: string[]
): Promise<void> => {
  if (baseKeys.length === 0) return

  await deleteR2Keys(env.STORAGE, expandR2KeysWithVariants(baseKeys))
}

// Soft-deletes all non-unavailable chapters for the given manga ids and reclaims storage.
export const softDeleteMangaChapters = async (
  env: { STORAGE: StorageBucketBinding, DB: D1Binding },
  mangaIds: string[]
): Promise<{ chapterIds: string[] }> => {
  if (mangaIds.length === 0) {
    return { chapterIds: [] }
  }

  const db = useDrizzle(env.DB)
  const chapterIds: string[] = []

  for (let i = 0; i < mangaIds.length; i += CHAPTER_ID_CHUNK) {
    const mangaChunk = mangaIds.slice(i, i + CHAPTER_ID_CHUNK)
    const rows = await db.select({ id: chapters.id })
      .from(chapters)
      .where(and(
        inArray(chapters.mangaId, mangaChunk),
        ne(chapters.status, ChapterStatus.Unavailable)
      ))
      .all()
    chapterIds.push(...rows.map(row => row.id))
  }

  if (chapterIds.length === 0) {
    return { chapterIds: [] }
  }

  for (let i = 0; i < chapterIds.length; i += CHAPTER_ID_CHUNK) {
    const chunk = chapterIds.slice(i, i + CHAPTER_ID_CHUNK)
    await db.update(chapters)
      .set({ status: ChapterStatus.Unavailable })
      .where(inArray(chapters.id, chunk))
  }

  await purgeChapterStorage(env, chapterIds)
  return { chapterIds }
}

// Repairs chapters left behind by manga soft-deletes before cascade cleanup existed.
export const reconcileOrphanedChaptersForDeletedManga = async (
  env: { STORAGE: StorageBucketBinding, DB: D1Binding }
): Promise<{ mangaIds: string[], chapterIds: string[] }> => {
  const db = useDrizzle(env.DB)
  const rows = await db.select({ mangaId: chapters.mangaId })
    .from(chapters)
    .innerJoin(manga, eq(chapters.mangaId, manga.id))
    .where(and(
      isNotNull(manga.deletedAt),
      ne(chapters.status, ChapterStatus.Unavailable)
    ))
    .all()

  const mangaIds = [...new Set(rows.map(row => row.mangaId))]
  const { chapterIds } = await softDeleteMangaChapters(env, mangaIds)
  return { mangaIds, chapterIds }
}
