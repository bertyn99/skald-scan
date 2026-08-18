import {
  ChapterStatus,
  chapters,
  type Chapter,
  type InsertChapter
} from '@skald-scan/shared'
import { and, asc, between, count, eq, inArray, lt, ne } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export type ChapterFieldPatch = Omit<Partial<InsertChapter>, 'id' | 'mangaId'>

export type ChapterSummaryRow = Pick<Chapter,
  'id' | 'title' | 'chapterNumber' | 'language' | 'pagesCount' | 'status'
>

export type ChapterListRow = ChapterSummaryRow & Pick<Chapter, 'createdAt'>

export type ChapterPruneRow = Pick<Chapter,
  'id' | 'title' | 'chapterNumber' | 'language' | 'status' | 'pagesCount' | 'sourceId'
>

export type ChapterStatusCount = {
  status: string | null
  count: number
}

export async function listChapterSummariesForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<ChapterSummaryRow[]> {
  return db.select({
    id: chapters.id,
    title: chapters.title,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language,
    pagesCount: chapters.pagesCount,
    status: chapters.status
  })
    .from(chapters)
    .where(eq(chapters.mangaId, mangaId))
    .orderBy(asc(chapters.chapterNumber))
    .all()
}

export async function listChaptersForManga(
  db: DrizzleD1Database,
  mangaId: string,
  options: { lang?: string, limit: number, offset: number }
): Promise<ChapterListRow[]> {
  const whereClause = options.lang
    ? and(eq(chapters.mangaId, mangaId), eq(chapters.language, options.lang))
    : eq(chapters.mangaId, mangaId)

  return db.select({
    id: chapters.id,
    title: chapters.title,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language,
    pagesCount: chapters.pagesCount,
    status: chapters.status,
    createdAt: chapters.createdAt
  })
    .from(chapters)
    .where(whereClause)
    .orderBy(asc(chapters.chapterNumber))
    .limit(options.limit)
    .offset(options.offset)
    .all()
}

export async function findChapterInManga(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string
): Promise<ChapterSummaryRow | null> {
  const row = await db.select({
    id: chapters.id,
    title: chapters.title,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language,
    pagesCount: chapters.pagesCount,
    status: chapters.status
  })
    .from(chapters)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
    .get()
  return row ?? null
}

export async function findChapterIdInManga(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string
): Promise<{ id: string } | null> {
  const row = await db.select({ id: chapters.id })
    .from(chapters)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
    .get()
  return row ?? null
}

export async function findAvailableSibling(
  db: DrizzleD1Database,
  input: {
    mangaId: string
    chapterNumber: number
    language: string | null | undefined
    excludeChapterId: string
  }
): Promise<{ id: string } | null> {
  const row = await db.select({ id: chapters.id })
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, input.mangaId),
      eq(chapters.chapterNumber, input.chapterNumber),
      eq(chapters.language, input.language ?? 'en'),
      eq(chapters.status, ChapterStatus.Available),
      ne(chapters.id, input.excludeChapterId)
    ))
    .get()
  return row ?? null
}

export async function findChapterNumberStatus(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string
): Promise<Pick<Chapter, 'chapterNumber' | 'status'> | null> {
  const row = await db.select({
    chapterNumber: chapters.chapterNumber,
    status: chapters.status
  })
    .from(chapters)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
    .get()
  return row ?? null
}

export async function updateChapterInManga(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string,
  patch: ChapterFieldPatch
): Promise<void> {
  await db.update(chapters)
    .set(patch)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
}

export async function updateChapterById(
  db: DrizzleD1Database,
  chapterId: string,
  patch: ChapterFieldPatch
): Promise<void> {
  await db.update(chapters).set(patch).where(eq(chapters.id, chapterId))
}

export async function markChapterUnavailable(
  db: DrizzleD1Database,
  chapterId: string,
  mangaId?: string
): Promise<void> {
  const whereClause = mangaId
    ? and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId))
    : eq(chapters.id, chapterId)
  await db.update(chapters)
    .set({ status: ChapterStatus.Unavailable })
    .where(whereClause)
    .run()
}

export async function markProcessingChapterUnavailable(
  db: DrizzleD1Database,
  chapterId: string
): Promise<number> {
  const updateResult = await db.update(chapters)
    .set({ status: ChapterStatus.Unavailable })
    .where(and(
      eq(chapters.id, chapterId),
      eq(chapters.status, ChapterStatus.Processing)
    ))

  return updateResult.meta?.changes ?? updateResult.meta?.rows_written ?? 0
}

export async function markChaptersUnavailable(
  db: DrizzleD1Database,
  mangaId: string,
  chapterIds: string[]
): Promise<void> {
  if (chapterIds.length === 0) return
  await db.update(chapters)
    .set({ status: ChapterStatus.Unavailable })
    .where(and(
      eq(chapters.mangaId, mangaId),
      inArray(chapters.id, chapterIds)
    ))
}

export async function listChaptersForPrune(
  db: DrizzleD1Database,
  mangaId: string
): Promise<ChapterPruneRow[]> {
  return db.select({
    id: chapters.id,
    title: chapters.title,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language,
    status: chapters.status,
    pagesCount: chapters.pagesCount,
    sourceId: chapters.sourceId
  })
    .from(chapters)
    .where(eq(chapters.mangaId, mangaId))
    .all()
}

export async function listChapterStatusCounts(
  db: DrizzleD1Database,
  mangaId: string
): Promise<ChapterStatusCount[]> {
  const rows = await db.select({
    status: chapters.status,
    count: count()
  })
    .from(chapters)
    .where(eq(chapters.mangaId, mangaId))
    .groupBy(chapters.status)
    .all()

  return rows.map(row => ({
    status: row.status,
    count: Number(row.count) || 0
  }))
}

export async function countStuckProcessingChapters(
  db: DrizzleD1Database,
  mangaId: string,
  stuckCutoff: Date
): Promise<number> {
  const row = await db.select({ count: count() })
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, mangaId),
      eq(chapters.status, ChapterStatus.Processing),
      lt(chapters.updatedAt, stuckCutoff)
    ))
    .get()
  return Number(row?.count) || 0
}

export type ExistingChapterRow = Pick<Chapter,
  'id' | 'chapterNumber' | 'language' | 'status' | 'sourceId' | 'pagesCount'
>

const existingChapterColumns = {
  id: chapters.id,
  chapterNumber: chapters.chapterNumber,
  language: chapters.language,
  status: chapters.status,
  sourceId: chapters.sourceId,
  pagesCount: chapters.pagesCount
}

export async function listExistingChaptersByIds(
  db: DrizzleD1Database,
  mangaId: string,
  chapterIds: string[]
): Promise<ExistingChapterRow[]> {
  if (chapterIds.length === 0) return []
  return db.select(existingChapterColumns)
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, mangaId),
      inArray(chapters.id, chapterIds)
    ))
    .all()
}

export async function listExistingChaptersInRange(
  db: DrizzleD1Database,
  mangaId: string,
  fromChapter: number,
  toChapter: number
): Promise<ExistingChapterRow[]> {
  return db.select(existingChapterColumns)
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, mangaId),
      between(chapters.chapterNumber, fromChapter, toChapter)
    ))
    .all()
}

export async function insertChapterIgnoreSourceConflict(
  db: DrizzleD1Database,
  values: Pick<InsertChapter,
  | 'id'
  | 'mangaId'
  | 'chapterNumber'
  | 'title'
  | 'language'
  | 'sourceId'
  | 'sourceChapterId'
  | 'status'
  >
): Promise<number | null> {
  const insertResult = await db.insert(chapters).values(values)
    .onConflictDoNothing({ target: [chapters.sourceId, chapters.sourceChapterId] })

  return insertResult.meta?.rows_written ?? insertResult.meta?.changes ?? null
}
