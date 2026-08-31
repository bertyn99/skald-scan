import { createError, defineEventHandler } from 'h3'

import { findChapterIdInManga } from '../../queries/chapters'
import { findProgressForChapter, upsertReadingProgress } from '../../queries/progress'
import {
  useDrizzle,
  readValidatedBody,
  requireAuthenticatedSession
} from '../../utils/storage'
import { upsertProgressBodySchema } from '../../schemas/body'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const body = await readValidatedBody(event, upsertProgressBodySchema)
  const { mangaId, chapterId, lastPageRead, read, scrollPosition, deviceLabel } = body

  const db = useDrizzle(event)

  const chapter = await findChapterIdInManga(db, mangaId, chapterId)

  if (!chapter) {
    throw createError({ statusCode: 400, statusMessage: 'Chapter does not belong to manga' })
  }

  const clientUpdatedAt = body.updatedAt ? new Date(body.updatedAt) : new Date(0)

  const existing = await findProgressForChapter(db, userId, chapterId)

  if (existing && existing.updatedAt !== null && existing.updatedAt > clientUpdatedAt) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict — server has newer progress',
      data: {
        chapterId: existing.chapterId,
        lastPageRead: existing.lastPageRead,
        scrollPosition: existing.scrollPosition,
        deviceLabel: existing.deviceLabel,
        updatedAt: existing.updatedAt
      }
    })
  }

  const result = await upsertReadingProgress(db, {
    id: crypto.randomUUID(),
    userId,
    mangaId,
    chapterId,
    lastPageRead,
    read,
    scrollPosition,
    deviceLabel,
    lastReadAt: new Date()
  })

  if (!result) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to upsert progress' })
  }

  return { success: true, updatedAt: result.updatedAt }
})
