import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { ensureUserLibraryCollection, findLibraryMembership } from '../../queries/library'
import { useDrizzle, readEventParam, requireAuthenticatedSession } from '../../utils/storage'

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
  const collectionId = await ensureUserLibraryCollection(db, userId)
  const saved = await findLibraryMembership(db, collectionId, mangaId)

  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  return { saved }
})
