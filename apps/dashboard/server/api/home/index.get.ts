import { defineEventHandler, setResponseHeader } from 'h3'

import { buildHomeFeed } from '../../services/home-feed'
import { resolveResponseLanguage } from '../../utils/language'
import {
  buildHomeCacheKey,
  HOME_CACHE_TTL_SECONDS,
  getCachedHome,
  getCatalogScoresGen,
  setCachedHome
} from '../../utils/nitro-cache'
import { useDrizzle } from '../../utils/storage'

const CACHE_CONTROL = 'public, max-age=15, s-maxage=60, stale-while-revalidate=120'

export default defineEventHandler(async (event) => {
  const { language: resolvedLang } = resolveResponseLanguage(event)
  const cacheKey = buildHomeCacheKey(resolvedLang)
  const cached = await getCachedHome<Awaited<ReturnType<typeof buildHomeFeed>>>(cacheKey)
  if (cached) {
    const scoresGen = await getCatalogScoresGen()
    setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
    setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
    setResponseHeader(event, 'ETag', `"home:v1:${resolvedLang}:${scoresGen}"`)
    return cached
  }

  const db = useDrizzle(event)
  const feed = await buildHomeFeed(db, resolvedLang)
  await setCachedHome(cacheKey, feed, HOME_CACHE_TTL_SECONDS)

  const scoresGen = await getCatalogScoresGen()
  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
  setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
  setResponseHeader(event, 'ETag', `"home:v1:${resolvedLang}:${scoresGen}"`)

  return feed
})
