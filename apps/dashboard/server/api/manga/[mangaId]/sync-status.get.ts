import { createError, defineEventHandler } from 'h3'

import { getPrimarySourceRow, useDrizzle, readEventParam, requireAuthenticatedSession } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const sync = await getPrimarySourceRow(db, mangaId)

  if (!sync) {
    throw createError({ statusCode: 404, statusMessage: 'Sync status not found for this manga' })
  }

  return sync
})
