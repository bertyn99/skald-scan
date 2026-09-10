import { defineEventHandler } from 'h3'

import { getAdminInboxSummary } from '../../../services/inbox/tickets'
import { requireAdminRole, useDrizzle } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  return getAdminInboxSummary(useDrizzle(event))
})
