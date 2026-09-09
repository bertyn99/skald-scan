import { createError, defineEventHandler } from 'h3'

import { buildAdminHomepage, saveAdminHomepage } from '../../../services/home-feed'
import { parseHomepagePutBody } from '../../../utils/homepage-manifest'
import { invalidateHomeCache } from '../../../utils/nitro-cache'
import { readEventBody, requireAdminRole, useDrizzle } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const body = await readEventBody(event)
  const parsed = parseHomepagePutBody(body)
  if (!parsed.ok) {
    throw createError({ statusCode: 400, statusMessage: parsed.error })
  }

  const db = useDrizzle(event)
  await saveAdminHomepage(db, parsed.sections)
  await invalidateHomeCache()
  return await buildAdminHomepage(db)
})
