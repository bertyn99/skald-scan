import { createError, defineEventHandler } from 'h3'

import { findUserCollection, listCollectionMangaRows } from '../../queries/library'
import { useDrizzle, readEventParam, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const collectionId = readEventParam(event, 'id')
  if (!collectionId) {
    throw createError({ statusCode: 400, statusMessage: 'collection id is required' })
  }

  const db = useDrizzle(event)

  const collection = await findUserCollection(db, collectionId, userId)

  if (!collection) {
    throw createError({ statusCode: 404, statusMessage: 'Collection not found' })
  }

  const rows = await listCollectionMangaRows(db, collectionId)

  return { manga: rows }
})
