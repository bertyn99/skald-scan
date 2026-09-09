import { defineEventHandler } from 'h3'

import { listUserCollections } from '../../queries/library'
import { useDrizzle, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  const userId = user.id

  const db = useDrizzle(event)
  const rows = await listUserCollections(db, userId)

  return { collections: rows }
})
