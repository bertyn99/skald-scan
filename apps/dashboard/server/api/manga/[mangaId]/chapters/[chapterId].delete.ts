import { chapters, ChapterStatus } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { getDatabaseFromEvent, getStorageFromEvent, purgeChapterStorage, useDrizzle, readEventParam, requireAdminRole } from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  const chapterId = readEventParam(event, 'chapterId')
  if (!mangaId || !chapterId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId and chapterId are required' })
  }

  const db = useDrizzle(event)

  await db.update(chapters)
    .set({ status: ChapterStatus.Unavailable })
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))

  // Purge R2 page objects for the deleted chapter to prevent orphaned storage
  const storage = getStorageFromEvent(event)
  const dbBinding = getDatabaseFromEvent(event)
  await purgeChapterStorage({ STORAGE: storage, DB: dbBinding }, [chapterId])

  return { deleted: true }
})
