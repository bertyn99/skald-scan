import { createError, defineEventHandler } from 'h3'

import { listProgressForManga } from '../../queries/progress'
import { useDrizzle, requireEventParam, getValidatedQuery, requireAuthenticatedSession } from '../../utils/storage'
import { readingProgressQuerySchema } from '../../schemas/query'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const mangaId = requireEventParam(event, 'mangaId')

  const db = useDrizzle(event)

  const query = await getValidatedQuery(event, readingProgressQuerySchema)
  const chapterId = query.chapterId

  const progress = await listProgressForManga(db, userId, mangaId, chapterId)

  return { progress }
})
