import { vi } from 'vitest'

import {
  getRequestSession,
  getUserSession,
  refreshSessionCookieCache,
  requireUserSession
} from './mocks/nuxt-imports'

Object.assign(globalThis, {
  getRequestSession,
  getUserSession,
  refreshSessionCookieCache,
  requireUserSession
})

vi.mock('../utils/nitro-cache', () => ({
  buildCatalogListCacheKey: (
    audience: string,
    lang: string,
    status: string,
    category: string,
    sort: string,
    limit: number,
    offset: number
  ) => `catalog:list:v1:${audience}:${lang}:${status}:${category}:${sort}:${limit}:${offset}`,
  CATALOG_LIST_CACHE_TTL_SECONDS: 120,
  CATALOG_POPULAR_TTL_SECONDS: 60,
  getCachedCatalogList: vi.fn().mockResolvedValue(null),
  setCachedCatalogList: vi.fn().mockResolvedValue(undefined),
  invalidateCatalogListCache: vi.fn().mockResolvedValue(undefined),
  invalidateEngagementCaches: vi.fn().mockResolvedValue(undefined),
  getCatalogScoresGen: vi.fn().mockResolvedValue(0),
  buildHomeCacheKey: (lang: string) => `home:feed:v1:${lang}`,
  HOME_CACHE_TTL_SECONDS: 60,
  getCachedHome: vi.fn().mockResolvedValue(null),
  setCachedHome: vi.fn().mockResolvedValue(undefined),
  invalidateHomeCache: vi.fn().mockResolvedValue(undefined),
  invalidateDiscoverCache: vi.fn().mockResolvedValue(undefined)
}))
