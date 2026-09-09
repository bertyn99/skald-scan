import { defineEventHandler, setResponseHeader } from 'h3'

import { getAdminCatalogStats } from '../../../queries/stats'
import { useDrizzle, requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const db = useDrizzle(event)

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const stats = await getAdminCatalogStats(db, sevenDaysAgo)

  setResponseHeader(event, 'Cache-Control', 'private, max-age=30, stale-while-revalidate=60')

  return stats
})
