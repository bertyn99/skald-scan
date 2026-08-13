import { ChapterStatus, FULL_SOURCE_IDS } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { findChapterNumberStatus, markChapterUnavailable, updateChapterById } from '../../../../../queries/chapters'
import { findMangaId } from '../../../../../queries/manga'
import { findLinkedSourceRow } from '../../../../../queries/sources'

import { getSource } from '../../../../../utils/sources'
import {
  purgeChapterStorage,
  readEventBody,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../../utils/storage'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../../../utils/sync-queue'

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

  const mangaRow = await findMangaId(db, mangaId)

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const chapterRow = await findChapterNumberStatus(db, mangaId, chapterId)

  if (!chapterRow) {
    throw createError({ statusCode: 404, statusMessage: 'Chapter not found' })
  }
  if (chapterRow.status === ChapterStatus.Processing) {
    throw createError({ statusCode: 409, statusMessage: 'Chapter is already being processed' })
  }

  const sourceRow = await findLinkedSourceRow(db, mangaId, sourceId)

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
      getSyncQueueRuntimeEnvFromEvent(event),
      [chapterId]
    )

    try {
      await updateChapterById(db, chapterId, {
        sourceId,
        sourceChapterId: sourceChapter.id,
        status: ChapterStatus.Processing
      })
    } catch {
      await markChapterUnavailable(db, chapterId)
      throw createError({ statusCode: 409, statusMessage: 'Chapter already linked to this source chapter' })
    }

    const jobId = crypto.randomUUID()

    await dispatchSyncQueueMessage(
      getSyncQueueRuntimeEnvFromEvent(event),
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
      await markChapterUnavailable(db, chapterId)
    }
    throw error
  }
})
