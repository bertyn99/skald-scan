import { defineEventHandler, setResponseHeader } from 'h3'

import { listMyAppReports } from '../../services/inbox/tickets'
import { requireAuthenticatedSession, useDrizzle } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return listMyAppReports(useDrizzle(event), user.id)
})
