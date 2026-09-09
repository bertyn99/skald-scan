import { createError, defineEventHandler } from 'h3'

import { findUserCollection, removeMangaFromCollection } from '../../../../queries/library'
import { useDrizzle, readEventParam, requireAuthenticatedSession } from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  const userId = user.id

  const collectionId = readEventParam(event, 'id')
  const mangaId = readEventParam(event, 'mangaId')
  if (!collectionId || !mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'collection id and mangaId are required' })
  }

  const db = useDrizzle(event)

  const collection = await findUserCollection(db, collectionId, userId)

  if (!collection) {
    throw createError({ statusCode: 404, statusMessage: 'Collection not found' })
  }

  await removeMangaFromCollection(db, collectionId, mangaId)

  return { removed: true }
})
