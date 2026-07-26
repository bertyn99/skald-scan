import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { removeLike } from '../../../services/engagement/likes'
import { invalidateEngagementCaches } from '../../../utils/nitro-cache'
import {
  readEventParam,
  requireAuthenticatedSession,
  useDrizzle
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const userId = event.context.authSession!.user!.id
  const db = useDrizzle(event)
  const result = await removeLike(db, userId, mangaId)
  await invalidateEngagementCaches()
  return result
})
