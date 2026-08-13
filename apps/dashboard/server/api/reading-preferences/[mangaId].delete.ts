import { createError, defineEventHandler } from 'h3'

import { deleteMangaPreference, findMangaPreference } from '../../queries/preferences'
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

  const existing = await findMangaPreference(db, userId, mangaId)

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Preference not found' })
  }

  await deleteMangaPreference(db, userId, mangaId)

  return { success: true }
})
