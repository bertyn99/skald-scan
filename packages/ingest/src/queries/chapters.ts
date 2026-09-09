import {
  ChapterStatus,
  chapters,
  mangaSources,
  type Chapter,
  type InsertChapter
} from '@skald-scan/shared'
import { and, asc, between, count, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle.ts'
import { QUEUE_PENDING_GRACE_MS } from '../utils/queue-jobs.ts'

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
  mangaId: string,
  extraWhere: SQL[] = []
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
    .where(and(eq(chapters.mangaId, mangaId), ...extraWhere))
    .orderBy(asc(chapters.chapterNumber))
    .all()
}

export async function listChaptersForManga(
  db: DrizzleD1Database,
  mangaId: string,
  options: { lang?: string, limit: number, offset: number, extraWhere?: SQL[] }
): Promise<ChapterListRow[]> {
  const filters: SQL[] = [eq(chapters.mangaId, mangaId)]
  if (options.lang) {
    filters.push(eq(chapters.language, options.lang))
  }
  if (options.extraWhere) {
    filters.push(...options.extraWhere)
  }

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
    .where(and(...filters))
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
  chapterId: string,
  extraWhere: SQL[] = []
): Promise<{ id: string } | null> {
  const row = await db.select({ id: chapters.id })
    .from(chapters)
    .where(and(
      eq(chapters.id, chapterId),
      eq(chapters.mangaId, mangaId),
      ...extraWhere
    ))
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
): Promise<{ id: string, pagesCount: number | null } | null> {
  const row = await db.select({
    id: chapters.id,
    pagesCount: chapters.pagesCount
  })
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, input.mangaId),
      eq(chapters.chapterNumber, input.chapterNumber),
      eq(chapters.language, input.language ?? 'en'),
      eq(chapters.status, ChapterStatus.Available),
      gt(chapters.pagesCount, 0),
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

export async function deleteChaptersByIds(
  db: DrizzleD1Database,
  mangaId: string,
  chapterIds: string[]
): Promise<void> {
  if (chapterIds.length === 0) return
  await db.delete(chapters).where(and(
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

/** Processing older than QUEUE_PENDING_GRACE_MS is not a live Download wave slot. */
function liveDownloadWaveFilter(now = new Date()) {
  return and(
    eq(chapters.status, ChapterStatus.Processing),
    gte(chapters.updatedAt, new Date(now.getTime() - QUEUE_PENDING_GRACE_MS))
  )
}

export async function countInFlightDownloads(
  db: DrizzleD1Database,
  mangaId: string,
  now = new Date()
): Promise<number> {
  const row = await db.select({ count: count() })
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, mangaId),
      liveDownloadWaveFilter(now)
    ))
    .get()
  return Number(row?.count) || 0
}

export async function listInFlightDownloadCounts(
  db: DrizzleD1Database,
  now = new Date()
): Promise<{
  byManga: Map<string, number>
  bySource: Map<string, number>
}> {
  const rows = await db.select({
    mangaId: chapters.mangaId,
    sourceId: chapters.sourceId,
    count: count()
  })
    .from(chapters)
    .where(liveDownloadWaveFilter(now))
    .groupBy(chapters.mangaId, chapters.sourceId)
    .all()

  const byManga = new Map<string, number>()
  const bySource = new Map<string, number>()
  for (const row of rows) {
    const n = Number(row.count) || 0
    byManga.set(row.mangaId, (byManga.get(row.mangaId) ?? 0) + n)
    if (row.sourceId) {
      bySource.set(row.sourceId, (bySource.get(row.sourceId) ?? 0) + n)
    }
  }
  return { byManga, bySource }
}

export type PendingDownloadRow = Pick<Chapter,
  'id' | 'mangaId' | 'sourceChapterId' | 'chapterNumber' | 'language' | 'sourceId'
> & {
  syncPriority: number | null
}

const pendingDownloadColumns = {
  id: chapters.id,
  mangaId: chapters.mangaId,
  sourceChapterId: chapters.sourceChapterId,
  chapterNumber: chapters.chapterNumber,
  language: chapters.language,
  sourceId: chapters.sourceId,
  syncPriority: mangaSources.syncPriority
}

function pendingDownloadDueFilter(now: Date) {
  return or(
    isNull(chapters.nextAttemptAt),
    lte(chapters.nextAttemptAt, now)
  )
}

export async function listPendingDownloads(
  db: DrizzleD1Database,
  options: {
    mangaId?: string
    limit?: number
    perMangaLimit?: number
    now?: Date
    extraChapterIds?: readonly string[]
  } = {}
): Promise<PendingDownloadRow[]> {
  const limit = options.limit ?? 80
  const now = options.now ?? new Date()
  const due = pendingDownloadDueFilter(now)
  const whereClause = options.mangaId
    ? and(
        eq(chapters.mangaId, options.mangaId),
        eq(chapters.status, ChapterStatus.Pending),
        isNotNull(chapters.sourceChapterId),
        due
      )
    : and(
        eq(chapters.status, ChapterStatus.Pending),
        isNotNull(chapters.sourceChapterId),
        due
      )

  const pending = options.perMangaLimit && !options.mangaId
    ? await listPendingDownloadsFair(db, whereClause, limit, options.perMangaLimit)
    : await db.select(pendingDownloadColumns)
      .from(chapters)
      .leftJoin(
        mangaSources,
        and(
          eq(mangaSources.mangaId, chapters.mangaId),
          eq(mangaSources.sourceId, chapters.sourceId)
        )
      )
      .where(whereClause)
      .orderBy(asc(chapters.chapterNumber), asc(chapters.language), asc(chapters.mangaId))
      .limit(limit)
      .all()

  const extraIds = [...new Set((options.extraChapterIds ?? []).filter(id => id.length > 0))]
    .filter(id => !pending.some(row => row.id === id))
  if (extraIds.length === 0) {
    return pending
  }

  const extra = await db.select(pendingDownloadColumns)
    .from(chapters)
    .leftJoin(
      mangaSources,
      and(
        eq(mangaSources.mangaId, chapters.mangaId),
        eq(mangaSources.sourceId, chapters.sourceId)
      )
    )
    .where(and(
      inArray(chapters.id, extraIds),
      eq(chapters.status, ChapterStatus.Pending),
      isNotNull(chapters.sourceChapterId),
      due
    ))
    .all()

  return pending.concat(extra)
}

async function listPendingDownloadsFair(
  db: DrizzleD1Database,
  whereClause: SQL | undefined,
  limit: number,
  perMangaLimit: number
): Promise<PendingDownloadRow[]> {
  const ranked = db
    .select({
      ...pendingDownloadColumns,
      rn: sql<number>`row_number() over (partition by ${chapters.mangaId} order by ${chapters.chapterNumber} asc, ${chapters.language} asc)`.as('rn')
    })
    .from(chapters)
    .leftJoin(
      mangaSources,
      and(
        eq(mangaSources.mangaId, chapters.mangaId),
        eq(mangaSources.sourceId, chapters.sourceId)
      )
    )
    .where(whereClause)
    .as('pending_ranked')

  return db
    .select({
      id: ranked.id,
      mangaId: ranked.mangaId,
      sourceChapterId: ranked.sourceChapterId,
      chapterNumber: ranked.chapterNumber,
      language: ranked.language,
      sourceId: ranked.sourceId,
      syncPriority: ranked.syncPriority
    })
    .from(ranked)
    .where(sql`${ranked.rn} <= ${perMangaLimit}`)
    .orderBy(asc(ranked.chapterNumber), asc(ranked.language), asc(ranked.mangaId))
    .limit(limit)
    .all()
}

export async function listPendingDownloadsForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<PendingDownloadRow[]> {
  return listPendingDownloads(db, { mangaId, limit: 200 })
}

export async function claimChapterForDownloadWave(
  db: DrizzleD1Database,
  chapterId: string,
  now = new Date()
): Promise<boolean> {
  const result = await db.update(chapters)
    .set({ status: ChapterStatus.Processing })
    .where(and(
      eq(chapters.id, chapterId),
      eq(chapters.status, ChapterStatus.Pending),
      pendingDownloadDueFilter(now)
    ))

  return (result.meta?.changes ?? result.meta?.rows_written ?? 0) > 0
}

export async function releaseChapterToPending(
  db: DrizzleD1Database,
  chapterId: string
): Promise<void> {
  await db.update(chapters)
    .set({
      status: ChapterStatus.Pending,
      nextAttemptAt: null
    })
    .where(and(
      eq(chapters.id, chapterId),
      eq(chapters.status, ChapterStatus.Processing)
    ))
}

export async function scheduleChapterDownloadRetry(
  db: DrizzleD1Database,
  chapterId: string,
  input: {
    attemptCount: number
    nextAttemptAt: Date
  }
): Promise<void> {
  await db.update(chapters)
    .set({
      status: ChapterStatus.Pending,
      downloadAttemptCount: input.attemptCount,
      nextAttemptAt: input.nextAttemptAt
    })
    .where(eq(chapters.id, chapterId))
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
  'id' | 'chapterNumber' | 'language' | 'status' | 'sourceId' | 'sourceChapterId' | 'pagesCount'
>

const existingChapterColumns = {
  id: chapters.id,
  chapterNumber: chapters.chapterNumber,
  language: chapters.language,
  status: chapters.status,
  sourceId: chapters.sourceId,
  sourceChapterId: chapters.sourceChapterId,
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
  toChapter: number,
  language?: string | null
): Promise<ExistingChapterRow[]> {
  return db.select(existingChapterColumns)
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, mangaId),
      between(chapters.chapterNumber, fromChapter, toChapter),
      language ? eq(chapters.language, language) : undefined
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
