export type MediaCacheKind =
  | 'immutable-variant'
  | 'external-preview'
  | 'external-library'
  | 'external-negative'

export type MediaCachePolicy = {
  cacheControl: string
  cf?: {
    cacheEverything: boolean
    cacheTtl: number
    cacheTtlByStatus: Record<string, number>
  }
}

const EXTERNAL_ERROR_TTL = {
  '403': 300,
  '404': 300,
  '500-599': 0
} as const

export function mediaCachePolicy(kind: MediaCacheKind): MediaCachePolicy {
  switch (kind) {
    case 'immutable-variant':
      return {
        cacheControl: 'public, max-age=31536000, immutable'
      }
    case 'external-preview':
      return {
        cacheControl: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
        cf: {
          cacheEverything: true,
          cacheTtl: 86400,
          cacheTtlByStatus: {
            '200-299': 86400,
            ...EXTERNAL_ERROR_TTL
          }
        }
      }
    case 'external-library':
      return {
        cacheControl: 'public, max-age=3600, stale-while-revalidate=86400',
        cf: {
          cacheEverything: true,
          cacheTtl: 3600,
          cacheTtlByStatus: {
            '200-299': 3600,
            ...EXTERNAL_ERROR_TTL
          }
        }
      }
    case 'external-negative':
      return {
        cacheControl: 'public, max-age=300'
      }
    default: {
      const _exhaustive: never = kind
      throw new Error(`Unhandled media cache kind: ${String(_exhaustive)}`)
    }
  }
}
