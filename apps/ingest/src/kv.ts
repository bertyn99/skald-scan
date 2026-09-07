import { createStorage, type Storage } from 'unstorage'
import cloudflareKVHTTPDriver from 'unstorage/drivers/cloudflare-kv-http'

import type { CacheKvBinding } from '@skald-scan/ingest/storage'

export function kvBindingFromStorage(storage: Storage): CacheKvBinding {
  return {
    async get(key, typeOrOptions) {
      const value = await storage.getItem(key)
      if (value == null) {
        return null
      }
      const type = typeof typeOrOptions === 'string'
        ? typeOrOptions
        : typeOrOptions?.type
      if (type === 'json') {
        return typeof value === 'string' ? JSON.parse(value) as unknown : value
      }
      return typeof value === 'string' ? value : JSON.stringify(value)
    },
    async put(key, value, options) {
      await storage.setItem(
        key,
        value,
        options?.expirationTtl != null ? { ttl: options.expirationTtl } : undefined
      )
    },
    async delete(key) {
      await storage.removeItem(key)
    }
  }
}

export function createHttpKvBinding(input: {
  accountId: string
  apiToken: string
  namespaceId: string
}): CacheKvBinding {
  return kvBindingFromStorage(createStorage({
    driver: cloudflareKVHTTPDriver({
      accountId: input.accountId,
      namespaceId: input.namespaceId,
      apiToken: input.apiToken
    })
  }))
}
