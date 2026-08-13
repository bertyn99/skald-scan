import { createError, defineEventHandler } from 'h3'

import { listUserCollections } from '../../queries/library'
import { useDrizzle, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const db = useDrizzle(event)
  const rows = await listUserCollections(db, userId)

  return { collections: rows }
})
