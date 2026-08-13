import { createError, defineEventHandler } from 'h3'

import { listProgressForManga } from '../../queries/progress'
import { useDrizzle, readEventParam, readEventQuery, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const query = readEventQuery(event)
  const chapterId = typeof query?.chapterId === 'string' ? query.chapterId : undefined

  const progress = await listProgressForManga(db, userId, mangaId, chapterId)

  return { progress }
})
