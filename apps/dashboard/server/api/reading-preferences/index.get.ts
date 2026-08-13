import { createError, defineEventHandler } from 'h3'

import { listUserPreferences } from '../../queries/preferences'
import { useDrizzle, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const db = useDrizzle(event)
  const rows = await listUserPreferences(db, userId)

  return { items: rows }
})
