import { createError, defineEventHandler } from 'h3'

import { ensureUserLibraryCollection, removeMangaFromCollection } from '../../queries/library'
import { invalidateEngagementCaches } from '../../utils/nitro-cache'
import { recomputeMangaPopularity } from '../../services/popularity/recompute-manga'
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

  await removeMangaFromCollection(db, collectionId, mangaId)

  await recomputeMangaPopularity(db, mangaId)
  await invalidateEngagementCaches()

  return { saved: false }
})
