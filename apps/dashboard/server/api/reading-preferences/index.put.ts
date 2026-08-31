import { createError, defineEventHandler } from 'h3'

import { upsertGlobalPreference, upsertMangaPreference } from '../../queries/preferences'
import {
  useDrizzle,
  readValidatedBody,
  requireAuthenticatedSession
} from '../../utils/storage'
import { readingPreferencesBodySchema } from '../../schemas/body'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const body = await readValidatedBody(event, readingPreferencesBodySchema)

  const mangaId = body.mangaId ?? null
  const precacheEnabled = body.precacheEnabled ?? true

  const db = useDrizzle(event)

  const values = {
    id: crypto.randomUUID(),
    userId,
    mangaId,
    readingMode: body.readingMode,
    quality: body.quality,
    precacheEnabled
  }

  const row = mangaId
    ? await upsertMangaPreference(db, values)
    : await upsertGlobalPreference(db, values)

  if (!row) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to upsert preference' })
  }

  return { success: true, preference: row }
})
