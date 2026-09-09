import { ChapterStatus } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { findChapterNumberStatus, markChapterUnavailable, updateChapterById } from '../../../../../queries/chapters'
import { findMangaId } from '../../../../../queries/manga'
import { findLinkedSourceRow } from '../../../../../queries/sources'

import { admitDownloadWave } from '../../../../../utils/download-wave'
import { getSources, isContentSource } from '../../../../../utils/sources'
import {
  purgeChapterStorage,
  readValidatedBody,
  requireEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../../utils/storage'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../../../utils/sync-queue'
import { redownloadChapterBodySchema } from '../../../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const chapterId = requireEventParam(event, 'chapterId')
  const { sourceId } = await readValidatedBody(event, redownloadChapterBodySchema)

  if (!isContentSource(sourceId)) {
    throw createError({ statusCode: 400, statusMessage: `Source "${sourceId}" does not support page downloads` })
  }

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

  const chaptersResult = await getSources().listing({
    sourceId,
    listingId: sourceRow.sourceMangaId
  }).chapters()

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

  const queueEnv = getSyncQueueRuntimeEnvFromEvent(event)

  try {
    await purgeChapterStorage(queueEnv, [chapterId])

    try {
      await updateChapterById(db, chapterId, {
        sourceId,
        sourceChapterId: sourceChapter.id,
        status: ChapterStatus.Pending,
        downloadAttemptCount: 0,
        nextAttemptAt: null
      })
    } catch {
      await markChapterUnavailable(db, chapterId)
      throw createError({ statusCode: 409, statusMessage: 'Chapter already linked to this source chapter' })
    }

    const wave = await admitDownloadWave(queueEnv, mangaId, {
      priorityChapterIds: [chapterId]
    })

    return {
      queued: true,
      admitted: wave.dispatched,
      chapterId,
      sourceId,
      sourceChapterId: sourceChapter.id
    }
  } catch (error) {
    if (error && typeof error === 'object' && !('statusCode' in error)) {
      await updateChapterById(db, chapterId, {
        status: ChapterStatus.Pending,
        nextAttemptAt: null
      })
    }
    throw error
  }
})
