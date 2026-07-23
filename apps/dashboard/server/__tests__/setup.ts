import { vi } from 'vitest'

vi.mock('../utils/nitro-cache', () => ({
  buildCatalogListCacheKey: (
    lang: string,
    status: string,
    genre: string,
    sort: string,
    limit: number,
    offset: number
  ) => `catalog:list:${lang}:${status}:${genre}:${sort}:${limit}:${offset}`,
  CATALOG_LIST_CACHE_TTL_SECONDS: 120,
  getCachedCatalogList: vi.fn().mockResolvedValue(null),
  setCachedCatalogList: vi.fn().mockResolvedValue(undefined),
  invalidateCatalogListCache: vi.fn().mockResolvedValue(undefined)
}))
