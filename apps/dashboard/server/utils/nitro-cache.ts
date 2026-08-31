import { useStorage } from 'nitropack/runtime'
import type { StorageValue } from 'unstorage'

export const CATALOG_SCORES_GEN_KEY = 'catalog:scores-gen'

export type CatalogAudience = 'reader' | 'admin'

export function buildDiscoverCacheKey(lang: string): string {
  return `discover:feed:v1:${lang}`
}

export function buildCatalogListCacheKey(
  audience: CatalogAudience,
  lang: string,
  status: string,
  category: string,
  sort: string,
  limit: number,
  offset: number
): string {
  return `catalog:list:v1:${audience}:${lang}:${status}:${category}:${sort}:${limit}:${offset}`
}

export const CATALOG_LIST_CACHE_TTL_SECONDS = 120
export const CATALOG_POPULAR_TTL_SECONDS = 60
export const DISCOVER_CACHE_TTL_SECONDS = 120
export const HOME_CACHE_TTL_SECONDS = 60

export function buildHomeCacheKey(lang: string): string {
  return `home:feed:v1:${lang}`
}

export async function getCatalogScoresGen(): Promise<number> {
  const storage = useStorage('cache')
  const value = await storage.getItem<number>(CATALOG_SCORES_GEN_KEY)
  return value ?? 0
}

export async function bumpCatalogScoresGen(): Promise<number> {
  const storage = useStorage('cache')
  const current = await getCatalogScoresGen()
  const next = current + 1
  await storage.setItem(CATALOG_SCORES_GEN_KEY, next)
  return next
}

export async function invalidateDiscoverCache(): Promise<void> {
  const storage = useStorage('cache')
  const discoverKeys = await storage.getKeys('discover:feed:v1:')
  const homeKeys = await storage.getKeys('home:feed:v1:')
  await Promise.all([...discoverKeys, ...homeKeys].map(key => storage.removeItem(key)))
  await bumpCatalogScoresGen()
}

export async function invalidateHomeCache(): Promise<void> {
  const storage = useStorage('cache')
  const keys = await storage.getKeys('home:feed:v1:')
  await Promise.all(keys.map(key => storage.removeItem(key)))
}

export async function invalidateCatalogSortKeys(sorts: string[]): Promise<void> {
  const storage = useStorage('cache')
  const keys = await storage.getKeys('catalog:list:v1:')
  const toRemove = keys.filter((key) => {
    for (const sort of sorts) {
      if (key.includes(`:${sort}:`)) return true
    }
    return false
  })
  await Promise.all(toRemove.map(key => storage.removeItem(key)))
  if (toRemove.length > 0) {
    await bumpCatalogScoresGen()
  }
}

export async function invalidateCatalogListCache(): Promise<void> {
  const storage = useStorage('cache')
  const keys = await storage.getKeys('catalog:list:v1:')
  const legacyKeys = await storage.getKeys('catalog:list:')
  await Promise.all([...keys, ...legacyKeys].map(key => storage.removeItem(key)))
  await bumpCatalogScoresGen()
}

export async function invalidateEngagementCaches(): Promise<void> {
  await invalidateDiscoverCache()
  await invalidateCatalogSortKeys(['popular', 'trending'])
}

export async function getCachedCatalogList<T>(key: string): Promise<T | null> {
  return useStorage('cache').getItem<T>(key)
}

export async function setCachedCatalogList<T>(
  key: string,
  value: T,
  ttl = CATALOG_LIST_CACHE_TTL_SECONDS
): Promise<void> {
  await useStorage('cache').setItem(key, value as StorageValue, { ttl })
}

export async function getCachedDiscover<T>(key: string): Promise<T | null> {
  return useStorage('cache').getItem<T>(key)
}

export async function setCachedDiscover<T>(
  key: string,
  value: T,
  ttl = DISCOVER_CACHE_TTL_SECONDS
): Promise<void> {
  await useStorage('cache').setItem(key, value as StorageValue, { ttl })
}

export async function getCachedHome<T>(key: string): Promise<T | null> {
  return useStorage('cache').getItem<T>(key)
}

export async function setCachedHome<T>(
  key: string,
  value: T,
  ttl = HOME_CACHE_TTL_SECONDS
): Promise<void> {
  await useStorage('cache').setItem(key, value as StorageValue, { ttl })
}
