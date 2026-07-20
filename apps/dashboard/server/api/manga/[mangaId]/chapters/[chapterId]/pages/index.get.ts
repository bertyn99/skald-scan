import { chapters, pages } from '@skald-scan/shared'
import { eq, and } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { readEventParam, requireAdminRole, useDrizzle } from '../../../../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  const chapterId = readEventParam(event, 'chapterId')

  if (!mangaId || !chapterId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'mangaId and chapterId are required'
    })
  }

  const db = useDrizzle(event)

  const [chapter] = await db.select({
    id: chapters.id,
    title: chapters.title,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language,
    pagesCount: chapters.pagesCount,
    status: chapters.status
  })
    .from(chapters)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
    .all()

  if (!chapter) {
    throw createError({ statusCode: 404, statusMessage: 'Chapter not found' })
  }

  const pageRecords = await db.select({
    pageNumber: pages.pageNumber,
    r2Key: pages.r2Key,
    imageUrl: pages.imageUrl,
    fileSize: pages.fileSize,
    width: pages.width,
    height: pages.height,
    createdAt: pages.createdAt
  })
    .from(pages)
    .where(eq(pages.chapterId, chapterId))
    .orderBy(pages.pageNumber)
    .all()

  const expectedCount = chapter.pagesCount ?? 0
  const actualCount = pageRecords.length
  const missingCount = Math.max(0, expectedCount - actualCount)
  const totalSize = pageRecords.reduce<number>((sum, p) => sum + (p.fileSize ?? 0), 0)

  return {
    chapter,
    pages: pageRecords,
    stats: {
      expectedCount,
      actualCount,
      missingCount,
      totalSize
    }
  }
})
