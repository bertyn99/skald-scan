import { defineEventHandler, setResponseHeader } from 'h3'

import { listGenreInventory } from '../../queries/catalog'
import { useDrizzle } from '../../utils/storage'

const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'

export default defineEventHandler(async (event) => {
  const db = useDrizzle(event)
  const genres = await listGenreInventory(db)

  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)

  return { genres }
})
