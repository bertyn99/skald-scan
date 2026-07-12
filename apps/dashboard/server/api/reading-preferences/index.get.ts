import { readingPreferences } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { useDrizzle, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const db = useDrizzle(event)

  const rows = await db.select()
    .from(readingPreferences)
    .where(eq(readingPreferences.userId, userId))
    .all()

  return { items: rows }
})
