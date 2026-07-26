import { createError, defineEventHandler, readBody, setResponseHeader } from 'h3'

import {
  type PopularityPutInput,
  updateAdminPopularity
} from '../../../services/popularity/admin-popularity'
import { invalidateEngagementCaches } from '../../../utils/nitro-cache'
import {
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const body = await readBody<PopularityPutInput>(event)
  if (!body || Object.keys(body).length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'At least one field is required' })
  }

  if (body.boostFactor != null && (body.boostFactor < 1 || body.boostFactor > 10)) {
    throw createError({ statusCode: 400, statusMessage: 'boostFactor must be between 1 and 10' })
  }

  if (body.boostUntil != null && body.boostUntil <= Date.now()) {
    throw createError({ statusCode: 400, statusMessage: 'boostUntil must be in the future' })
  }

  if (body.sourceSeedOverride != null && (body.sourceSeedOverride < 0 || body.sourceSeedOverride > 1)) {
    throw createError({ statusCode: 400, statusMessage: 'sourceSeedOverride must be between 0 and 1' })
  }

  const db = useDrizzle(event)
  const snapshot = await updateAdminPopularity(db, mangaId, body)
  await invalidateEngagementCaches()
  return snapshot
})
