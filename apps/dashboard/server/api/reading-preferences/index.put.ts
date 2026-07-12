import { readingPreferences, ReadingMode, ImageQuality } from '@skald-scan/shared'
import { sql } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  useDrizzle,
  readEventBody,
  requireAuthenticatedSession
} from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const body = await readEventBody<{
    mangaId?: string
    readingMode: string
    quality: string
    precacheEnabled?: boolean
  }>(event)

  const validModes = Object.values(ReadingMode) as string[]
  const validQualities = Object.values(ImageQuality) as string[]

  if (!validModes.includes(body.readingMode) || !validQualities.includes(body.quality)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid readingMode or quality' })
  }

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

  const setValues = {
    readingMode: body.readingMode,
    quality: body.quality,
    precacheEnabled
  }

  if (mangaId) {
    const [row] = await db.insert(readingPreferences)
      .values(values)
      .onConflictDoUpdate({
        target: [readingPreferences.userId, readingPreferences.mangaId],
        targetWhere: sql`manga_id IS NOT NULL`,
        set: setValues
      })
      .returning()

    if (!row) {
      throw createError({ statusCode: 500, statusMessage: 'Failed to upsert preference' })
    }

    return { success: true, preference: row }
  }

  const [row] = await db.insert(readingPreferences)
    .values(values)
    .onConflictDoUpdate({
      target: [readingPreferences.userId],
      targetWhere: sql`manga_id IS NULL`,
      set: setValues
    })
    .returning()

  if (!row) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to upsert preference' })
  }

  return { success: true, preference: row }
})
