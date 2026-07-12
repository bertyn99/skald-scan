import { readingPreferences } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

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

  const existing = await db.select()
    .from(readingPreferences)
    .where(and(
      eq(readingPreferences.userId, userId),
      eq(readingPreferences.mangaId, mangaId)
    ))
    .get()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Preference not found' })
  }

  await db.delete(readingPreferences)
    .where(and(
      eq(readingPreferences.userId, userId),
      eq(readingPreferences.mangaId, mangaId)
    ))
    .run()

  return { success: true }
})
