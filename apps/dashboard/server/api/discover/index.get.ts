import { defineEventHandler, setResponseHeader } from 'h3'

import { buildDiscoverFeed } from '../../services/discover-feed'
import { resolveResponseLanguage } from '../../utils/language'
import {
  buildDiscoverCacheKey,
  DISCOVER_CACHE_TTL_SECONDS,
  getCachedDiscover,
  getCatalogScoresGen,
  setCachedDiscover
} from '../../utils/nitro-cache'
import { useDrizzle } from '../../utils/storage'

const CACHE_CONTROL = 'public, max-age=30, s-maxage=120, stale-while-revalidate=300'

export default defineEventHandler(async (event) => {
  const { language: resolvedLang } = resolveResponseLanguage(event)
  const cacheKey = buildDiscoverCacheKey(resolvedLang)
  const cached = await getCachedDiscover<Awaited<ReturnType<typeof buildDiscoverFeed>>>(cacheKey)
  if (cached) {
    const scoresGen = await getCatalogScoresGen()
    setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
    setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
    setResponseHeader(event, 'ETag', `"discover:v1:${resolvedLang}:${scoresGen}"`)
    return cached
  }

  const db = useDrizzle(event)
  const feed = await buildDiscoverFeed(db, resolvedLang)
  await setCachedDiscover(cacheKey, feed, DISCOVER_CACHE_TTL_SECONDS)

  const scoresGen = await getCatalogScoresGen()
  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
  setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
  setResponseHeader(event, 'ETag', `"discover:v1:${resolvedLang}:${scoresGen}"`)

  return feed
})
