import { createError, defineEventHandler } from 'h3'

import { findChapterInManga } from '../../../../../../queries/chapters'
import { listPagesForChapter } from '../../../../../../queries/pages'
import { readEventParam, requireAdminRole, useDrizzle } from '../../../../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  const chapterId = readEventParam(event, 'chapterId')

  if (!mangaId || !chapterId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'mangaId and chapterId are required'
    })
  }

  const db = useDrizzle(event)

  const chapter = await findChapterInManga(db, mangaId, chapterId)

  if (!chapter) {
    throw createError({ statusCode: 404, statusMessage: 'Chapter not found' })
  }

  const pageRecords = await listPagesForChapter(db, mangaId, chapterId)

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
