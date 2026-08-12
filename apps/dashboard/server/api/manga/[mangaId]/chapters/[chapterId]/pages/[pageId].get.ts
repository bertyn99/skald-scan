import { pages } from '@skald-scan/shared'
import { eq, and } from 'drizzle-orm'
import { createError, defineEventHandler, getQuery, sendRedirect } from 'h3'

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
  const pageRecord = await db.select({ r2Key: pages.r2Key, imageUrl: pages.imageUrl })
    .from(pages)
    .where(and(eq(pages.chapterId, chapterId), eq(pages.pageNumber, pageNumber)))
    .get()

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
