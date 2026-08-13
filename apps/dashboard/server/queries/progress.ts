import {
  chapters,
  readingProgress,
  type InsertReadingProgress,
  type ReadingProgress
} from '@skald-scan/shared'
import { and, desc, eq } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

const BOOKSHELF_LIMIT = 500

export type BookshelfProgressRow = Pick<ReadingProgress,
  | 'mangaId'
  | 'chapterId'
  | 'lastPageRead'
  | 'lastReadAt'
  | 'scrollPosition'
  | 'read'
  | 'updatedAt'
> & { chapterNumber: number }

export type MangaProgressRow = Pick<ReadingProgress,
  'id' | 'chapterId' | 'lastPageRead' | 'read' | 'lastReadAt' | 'scrollPosition' | 'updatedAt'
>

export type ProgressConflictRow = Pick<ReadingProgress,
  'chapterId' | 'lastPageRead' | 'scrollPosition' | 'deviceLabel' | 'updatedAt'
>

export async function listUserBookshelfProgress(
  db: DrizzleD1Database,
  userId: string
): Promise<BookshelfProgressRow[]> {
  return db.select({
    mangaId: readingProgress.mangaId,
    chapterId: readingProgress.chapterId,
    lastPageRead: readingProgress.lastPageRead,
    lastReadAt: readingProgress.lastReadAt,
    scrollPosition: readingProgress.scrollPosition,
    read: readingProgress.read,
    updatedAt: readingProgress.updatedAt,
    chapterNumber: chapters.chapterNumber
  })
    .from(readingProgress)
    .innerJoin(chapters, eq(readingProgress.chapterId, chapters.id))
    .where(eq(readingProgress.userId, userId))
    .orderBy(desc(readingProgress.lastReadAt))
    .limit(BOOKSHELF_LIMIT)
    .all()
}

export async function listProgressForManga(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string,
  chapterId?: string
): Promise<MangaProgressRow[]> {
  const conditions = [
    eq(readingProgress.mangaId, mangaId),
    eq(readingProgress.userId, userId)
  ]
  if (chapterId) {
    conditions.push(eq(readingProgress.chapterId, chapterId))
  }

  return db.select({
    id: readingProgress.id,
    chapterId: readingProgress.chapterId,
    lastPageRead: readingProgress.lastPageRead,
    read: readingProgress.read,
    lastReadAt: readingProgress.lastReadAt,
    scrollPosition: readingProgress.scrollPosition,
    updatedAt: readingProgress.updatedAt
  })
    .from(readingProgress)
    .where(and(...conditions))
    .all()
}

export async function findProgressForChapter(
  db: DrizzleD1Database,
  userId: string,
  chapterId: string
): Promise<ProgressConflictRow | null> {
  const row = await db.select({
    chapterId: readingProgress.chapterId,
    lastPageRead: readingProgress.lastPageRead,
    scrollPosition: readingProgress.scrollPosition,
    deviceLabel: readingProgress.deviceLabel,
    updatedAt: readingProgress.updatedAt
  })
    .from(readingProgress)
    .where(and(eq(readingProgress.userId, userId), eq(readingProgress.chapterId, chapterId)))
    .get()
  return row ?? null
}

export async function upsertReadingProgress(
  db: DrizzleD1Database,
  values: Pick<InsertReadingProgress,
    | 'id'
    | 'userId'
    | 'mangaId'
    | 'chapterId'
    | 'lastPageRead'
    | 'read'
    | 'scrollPosition'
    | 'deviceLabel'
    | 'lastReadAt'
  >
): Promise<{ updatedAt: Date | null } | null> {
  const [result] = await db.insert(readingProgress)
    .values(values)
    .onConflictDoUpdate({
      target: [readingProgress.userId, readingProgress.chapterId],
      set: {
        mangaId: values.mangaId,
        lastPageRead: values.lastPageRead,
        read: values.read,
        scrollPosition: values.scrollPosition,
        deviceLabel: values.deviceLabel,
        lastReadAt: values.lastReadAt
      }
    })
    .returning({ updatedAt: readingProgress.updatedAt })

  return result ?? null
}
