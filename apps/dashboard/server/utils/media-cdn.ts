import { createError, getRequestHeader, getRequestIP, type H3Event } from 'h3'

import {
  MediaCdnQueryError,
  type MediaCdnQuery
} from './image-optimization'
import { withMediaEdgeCache } from './media-cdn-edge-cache'
import { ImageDecodeLimitError } from './image-sharp'
import {
  serveMediaImageFromR2,
  type ServeMediaImageOptions
} from './media-image'
import { getCloudflareStorageEnv, type StorageBucketBinding } from './storage'

export type ServeMediaOrThrowOptions = {
  /** Use Workers Cache API (`caches.default`). Default true; set false for admin-only routes. */
  edgeCache?: boolean
}

export function getMediaCdnClientKey(event: H3Event): string {
  try {
    const cfConnectingIp = getRequestHeader(event, 'cf-connecting-ip')
    if (cfConnectingIp?.trim()) {
      return cfConnectingIp.trim()
    }
    return getRequestIP(event, { xForwardedFor: false }) ?? 'anonymous'
  } catch {
    return 'anonymous'
  }
}

export function getOptionalCacheKv(event: H3Event) {
  try {
    return getCloudflareStorageEnv(event).CACHE
  } catch {
    return undefined
  }
}

export function mediaCdnServeOptions(event: H3Event): Pick<ServeMediaImageOptions, 'clientKey' | 'cacheKv'> {
  return {
    clientKey: getMediaCdnClientKey(event),
    cacheKv: getOptionalCacheKv(event)
  }
}

export async function serveMediaOrThrow(
  storage: StorageBucketBinding,
  objectKey: string,
  query: MediaCdnQuery,
  event: H3Event,
  notFoundMessage: string,
  options: ServeMediaOrThrowOptions = {}
): Promise<Response> {
  const edgeCacheEnabled = options.edgeCache !== false

  try {
    const response = await withMediaEdgeCache(
      event,
      async () => {
        const inner = await serveMediaImageFromR2(
          storage,
          objectKey,
          query,
          mediaCdnServeOptions(event)
        )
        return inner
      },
      { enabled: edgeCacheEnabled }
    )

    if (!response) {
      throw createError({ statusCode: 404, statusMessage: notFoundMessage })
    }
    return response
  } catch (error) {
    if (error instanceof MediaCdnQueryError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    }
    if (error instanceof ImageDecodeLimitError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    }
    if (
      error
      && typeof error === 'object'
      && 'statusCode' in error
      && (error as { statusCode: number }).statusCode === 429
    ) {
      throw createError({
        statusCode: 429,
        statusMessage: (error as { statusMessage?: string }).statusMessage ?? 'Too many requests'
      })
    }
    throw error
  }
}
