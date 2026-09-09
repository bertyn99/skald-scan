import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { getAdminPopularitySnapshot } from '../../../services/popularity/admin-popularity'
import {
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)
  return getAdminPopularitySnapshot(db, mangaId)
})
