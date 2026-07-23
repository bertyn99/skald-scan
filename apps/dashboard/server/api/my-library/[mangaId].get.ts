import { collectionManga } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { ensureUserFavoritesCollection } from '../../utils/favorites-collection'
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
  const collectionId = await ensureUserFavoritesCollection(db, userId)

  const row = await db.select({ mangaId: collectionManga.mangaId })
    .from(collectionManga)
    .where(and(
      eq(collectionManga.collectionId, collectionId),
      eq(collectionManga.mangaId, mangaId)
    ))
    .get()

  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  return { saved: Boolean(row) }
})
