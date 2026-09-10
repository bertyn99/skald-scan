import { defineEventHandler, setResponseHeader } from 'h3'

import { listMyCatalogProposals } from '../../services/inbox/tickets'
import { requireAuthenticatedSession, useDrizzle } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return listMyCatalogProposals(useDrizzle(event), user.id)
})
