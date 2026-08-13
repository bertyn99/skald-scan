import { createError, defineEventHandler, getQuery, sendRedirect } from 'h3'

import { findChapterIdInManga } from '../../../../../../queries/chapters'
import { findPageMedia } from '../../../../../../queries/pages'
import { isAllowedExternalMediaUrl } from '../../../../../../utils/cover'
import { assertMangaReadable } from '../../../../../../utils/catalog-visibility'
import { serveMediaOrThrow } from '../../../../../../utils/media-cdn'
import {
  buildPageR2Key,
  getStorageFromEvent,
  readEventParam,
  useDrizzle
} from '../../../../../../utils/storage'

export default defineEventHandler(async (event) => {
  const mangaId = readEventParam(event, 'mangaId')
  const chapterId = readEventParam(event, 'chapterId')
  const pageId = readEventParam(event, 'pageId')

  if (!mangaId || !chapterId || !pageId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'mangaId, chapterId, and pageId are required'
    })
  }

  const pageNumber = Number.parseInt(pageId, 10)
  if (!Number.isFinite(pageNumber) || pageNumber < 1) {
    throw createError({ statusCode: 400, statusMessage: 'pageId must be a positive number' })
  }

  await assertMangaReadable(event, mangaId)

  const db = useDrizzle(event)
  const pageRecord = await findPageMedia(db, mangaId, chapterId, pageNumber)

  if (!pageRecord) {
    const owned = await findChapterIdInManga(db, mangaId, chapterId)
    if (!owned) {
      throw createError({ statusCode: 404, statusMessage: 'Page image not found' })
    }
  }

  const storage = getStorageFromEvent(event)
  const pageKey = pageRecord?.r2Key ?? buildPageR2Key(mangaId, chapterId, pageNumber)
  const query = getQuery(event)

  try {
    return await serveMediaOrThrow(
      storage,
      pageKey,
      query,
      event,
      'Page image not found'
    )
  } catch (error) {
    const statusCode = error && typeof error === 'object' && 'statusCode' in error
      ? (error as { statusCode: number }).statusCode
      : undefined
    if (
      statusCode === 404
      && pageRecord?.imageUrl
      && isAllowedExternalMediaUrl(pageRecord.imageUrl)
    ) {
      return sendRedirect(event, pageRecord.imageUrl, 302)
    }
    throw error
  }
})
