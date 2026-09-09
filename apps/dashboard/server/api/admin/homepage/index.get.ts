import { defineEventHandler } from 'h3'

import { buildAdminHomepage } from '../../../services/home-feed'
import { requireAdminRole, useDrizzle } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const db = useDrizzle(event)
  return await buildAdminHomepage(db)
})
