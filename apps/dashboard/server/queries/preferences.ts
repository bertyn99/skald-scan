import {
  readingPreferences,
  type InsertReadingPreference,
  type ReadingPreference
} from '@skald-scan/shared'
import { and, eq, sql } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export type PreferenceUpsertValues = Pick<InsertReadingPreference,
  'id' | 'userId' | 'mangaId' | 'readingMode' | 'quality' | 'precacheEnabled'
>

export async function listUserPreferences(
  db: DrizzleD1Database,
  userId: string
): Promise<ReadingPreference[]> {
  return db.select()
    .from(readingPreferences)
    .where(eq(readingPreferences.userId, userId))
    .all()
}

export async function findMangaPreference(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
): Promise<ReadingPreference | null> {
  const row = await db.select()
    .from(readingPreferences)
    .where(and(
      eq(readingPreferences.userId, userId),
      eq(readingPreferences.mangaId, mangaId)
    ))
    .get()
  return row ?? null
}

export async function upsertMangaPreference(
  db: DrizzleD1Database,
  values: PreferenceUpsertValues
): Promise<ReadingPreference | null> {
  const [row] = await db.insert(readingPreferences)
    .values(values)
    .onConflictDoUpdate({
      target: [readingPreferences.userId, readingPreferences.mangaId],
      targetWhere: sql`manga_id IS NOT NULL`,
      set: {
        readingMode: values.readingMode,
        quality: values.quality,
        precacheEnabled: values.precacheEnabled
      }
    })
    .returning()

  return row ?? null
}

export async function upsertGlobalPreference(
  db: DrizzleD1Database,
  values: PreferenceUpsertValues
): Promise<ReadingPreference | null> {
  const [row] = await db.insert(readingPreferences)
    .values(values)
    .onConflictDoUpdate({
      target: [readingPreferences.userId],
      targetWhere: sql`manga_id IS NULL`,
      set: {
        readingMode: values.readingMode,
        quality: values.quality,
        precacheEnabled: values.precacheEnabled
      }
    })
    .returning()

  return row ?? null
}

export async function deleteMangaPreference(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
): Promise<void> {
  await db.delete(readingPreferences)
    .where(and(
      eq(readingPreferences.userId, userId),
      eq(readingPreferences.mangaId, mangaId)
    ))
    .run()
}
