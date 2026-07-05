import { chapters, ChapterStatus, FULL_SOURCE_IDS, manga, mangaSources } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { getSource } from '../../../../../utils/sources'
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
} from '../../../../../utils/storage'
import { dispatchSyncQueueMessage } from '../../../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const chapterId = readEventParam(event, 'chapterId')
  if (!chapterId) {
    throw createError({ statusCode: 400, statusMessage: 'chapterId is required' })
  }

  const body = await readEventBody<{ sourceId: string }>(event)
  const sourceId = body?.sourceId
  if (!sourceId || typeof sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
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

  const chapterRow = await db.select({ chapterNumber: chapters.chapterNumber, status: chapters.status })
    .from(chapters)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
    .get()

  if (!chapterRow) {
    throw createError({ statusCode: 404, statusMessage: 'Chapter not found' })
  }
  if (chapterRow.status === ChapterStatus.Processing) {
    throw createError({ statusCode: 409, statusMessage: 'Chapter is already being processed' })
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

  const sourceChapter = chaptersResult.data.find(
    ch => ch.chapterNumber === chapterRow.chapterNumber
  )

  if (!sourceChapter) {
    throw createError({
      statusCode: 404,
      statusMessage: `Chapter ${chapterRow.chapterNumber} not found on source "${sourceId}"`
    })
  }

  if (sourceChapter.isUnavailable) {
    throw createError({
      statusCode: 400,
      statusMessage: `Chapter ${chapterRow.chapterNumber} is unavailable (DMCA) on source "${sourceId}"`
    })
  }
  try {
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

    return {
      queued: true,
      jobId,
      chapterId,
      sourceId,
      sourceChapterId: sourceChapter.id
    }
  } catch (error) {
    // Best-effort revert: mark chapter Unavailable so it's visible as broken
    if (error && typeof error === 'object' && !('statusCode' in error)) {
      await db.update(chapters).set({ status: ChapterStatus.Unavailable }).where(eq(chapters.id, chapterId)).run()
    }
    throw error
  }
})
