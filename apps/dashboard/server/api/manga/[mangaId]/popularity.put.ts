import { defineEventHandler, setResponseHeader } from 'h3'

import {
  updateAdminPopularity
} from '../../../services/popularity/admin-popularity'
import { invalidateEngagementCaches } from '../../../utils/nitro-cache'
import {
  readValidatedBody,
  requireEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { popularityPutBodySchema } from '../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const mangaId = requireEventParam(event, 'mangaId')
  const body = await readValidatedBody(event, popularityPutBodySchema)

  const db = useDrizzle(event)
  const snapshot = await updateAdminPopularity(db, mangaId, body)
  await invalidateEngagementCaches()
  return snapshot
})
