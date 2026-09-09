import { createError, defineEventHandler } from 'h3'

import { markChapterUnavailable } from '../../../../queries/chapters'
import { getDatabaseFromEvent, getStorageFromEvent, purgeChapterStorage, useDrizzle, readEventParam, requireAdminRole } from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  const chapterId = readEventParam(event, 'chapterId')
  if (!mangaId || !chapterId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId and chapterId are required' })
  }

  const db = useDrizzle(event)

  await markChapterUnavailable(db, chapterId, mangaId)

  const storage = getStorageFromEvent(event)
  const dbBinding = getDatabaseFromEvent(event)
  await purgeChapterStorage({ STORAGE: storage, DB: dbBinding }, [chapterId])

  return { deleted: true }
})
