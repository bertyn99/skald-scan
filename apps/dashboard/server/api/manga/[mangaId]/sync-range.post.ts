import { chapters, ChapterStatus, FULL_SOURCE_IDS, manga, mangaSources } from '@skald-scan/shared'
import { and, between, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { getSource } from '../../../utils/sources'
import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  getSyncDownloadQueueFromEvent,
  getSyncQueueFromEvent,
  purgeChapterStorage,
  readEventBody,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { dispatchSyncQueueMessage } from '../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const body = await readEventBody<{
    sourceId: string
    fromChapter: number
    toChapter: number
  }>(event)

  const sourceId = body?.sourceId
  if (!sourceId || typeof sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }

  const fromChapter = body?.fromChapter
  if (typeof fromChapter !== 'number' || !Number.isFinite(fromChapter) || fromChapter < 0) {
    throw createError({ statusCode: 400, statusMessage: 'fromChapter must be a non-negative number' })
  }

  const toChapter = body?.toChapter
  if (typeof toChapter !== 'number' || !Number.isFinite(toChapter) || toChapter < 0) {
    throw createError({ statusCode: 400, statusMessage: 'toChapter must be a non-negative number' })
  }

  if (fromChapter > toChapter) {
    throw createError({ statusCode: 400, statusMessage: 'fromChapter must be less than or equal to toChapter' })
  }

  // Reject metadata-only sources — only FULL sources can serve pages.
  if (!FULL_SOURCE_IDS.has(sourceId)) {
    throw createError({ statusCode: 400, statusMessage: `Source "${sourceId}" does not support page downloads` })
  }

  // Validate the sourceId is a registered provider.
  getSource(sourceId)

  const db = useDrizzle(event)

  const mangaRow = await db.select({ id: manga.id })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const sourceRow = await db.select({
    id: mangaSources.id,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(mangaSources)
    .where(and(eq(mangaSources.mangaId, mangaId), eq(mangaSources.sourceId, sourceId)))
    .get()

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'Source not linked to this manga' })
  }

  const chaptersResult = await getSource(sourceId).getMangaChapters(sourceRow.sourceMangaId)

  const rangeChapters = chaptersResult.data.filter(
    ch => ch.chapterNumber >= fromChapter && ch.chapterNumber <= toChapter && !ch.isUnavailable
  )

  if (rangeChapters.length > 50) {
    throw createError({ statusCode: 400, statusMessage: 'Range too large: max 50 chapters per sync' })
  }

  const existingChapters = await db.select({ id: chapters.id, chapterNumber: chapters.chapterNumber })
    .from(chapters)
    .where(and(eq(chapters.mangaId, mangaId), between(chapters.chapterNumber, fromChapter, toChapter)))
    .all()
  const existingMap = new Map(existingChapters.map(r => [r.chapterNumber, r.id]))

  const result: Array<{
    id: string
    chapterNumber: number
    sourceId: string
    action: 'updated' | 'created'
    error?: string
  }> = []

  const skipped: Array<{
    chapterNumber: number
    sourceChapterId: string
    reason: string
  }> = []

  for (const sourceChapter of rangeChapters) {
    const existingId = existingMap.get(sourceChapter.chapterNumber)

    const chapterId = existingId || crypto.randomUUID()
    const action: 'updated' | 'created' = existingId ? 'updated' : 'created'

    try {
      if (existingId) {
        await purgeChapterStorage(
          { STORAGE: getStorageFromEvent(event), DB: getDatabaseFromEvent(event) },
          [chapterId]
        )

        try {
          await db.update(chapters)
            .set({
              sourceId,
              sourceChapterId: sourceChapter.id,
              status: ChapterStatus.Processing
            })
            .where(eq(chapters.id, chapterId))
        } catch {
          await db.update(chapters).set({ status: ChapterStatus.Unavailable }).where(eq(chapters.id, chapterId)).run()
          throw createError({ statusCode: 409, statusMessage: 'Chapter already linked to this source chapter' })
        }
      } else {
        const insertResult = await db.insert(chapters).values({
          id: chapterId,
          mangaId,
          chapterNumber: sourceChapter.chapterNumber,
          title: sourceChapter.title,
          language: sourceChapter.language,
          sourceId,
          sourceChapterId: sourceChapter.id,
          status: ChapterStatus.Processing
        }).onConflictDoNothing({ target: [chapters.sourceId, chapters.sourceChapterId] })

        if (insertResult.meta && insertResult.meta.rows_written === 0) {
          skipped.push({
            chapterNumber: sourceChapter.chapterNumber,
            sourceChapterId: sourceChapter.id,
            reason: 'Source chapter already linked to another chapter'
          })
          continue
        }
      }

      const jobId = crypto.randomUUID()

      await dispatchSyncQueueMessage(
        {
          DB: getDatabaseFromEvent(event),
          STORAGE: getStorageFromEvent(event),
          SYNC_QUEUE: getSyncQueueFromEvent(event),
          SYNC_DOWNLOAD_QUEUE: getSyncDownloadQueueFromEvent(event)
        },
        {
          type: 'download-pages',
          jobId,
          mangaId,
          chapterId,
          sourceId,
          sourceChapterId: sourceChapter.id
        }
      )

      result.push({
        id: chapterId,
        chapterNumber: sourceChapter.chapterNumber,
        sourceId,
        action
      })
    } catch (error) {
      // Best-effort revert: mark chapter Unavailable so it's visible as broken
      await db.update(chapters).set({ status: ChapterStatus.Unavailable }).where(eq(chapters.id, chapterId)).run()
      result.push({
        id: chapterId,
        chapterNumber: sourceChapter.chapterNumber,
        sourceId,
        action,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  return {
    queued: result.length,
    chapters: result,
    skipped
  }
})
