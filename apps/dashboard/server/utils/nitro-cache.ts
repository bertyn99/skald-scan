import { useStorage } from 'nitropack/runtime'
import type { StorageValue } from 'unstorage'

export function buildCatalogListCacheKey(
  lang: string,
  status: string,
  genre: string,
  sort: string,
  limit: number,
  offset: number
): string {
  return `catalog:list:${lang}:${status}:${genre}:${sort}:${limit}:${offset}`
}

export const CATALOG_LIST_CACHE_TTL_SECONDS = 120

export async function invalidateCatalogListCache(): Promise<void> {
  const storage = useStorage('cache')
  const keys = await storage.getKeys('catalog:list:')
  await Promise.all(keys.map(key => storage.removeItem(key)))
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
