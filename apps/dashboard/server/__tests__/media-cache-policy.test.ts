import { describe, expect, it } from 'vitest'

import { mediaCachePolicy } from '../utils/media-cache-policy'

describe('mediaCachePolicy', () => {
  it('uses immutable long cache for stored variants', () => {
    expect(mediaCachePolicy('immutable-variant')).toEqual({
      cacheControl: 'public, max-age=31536000, immutable'
    })
  })

  it('uses preview SWR and edge TTL for external previews', () => {
    expect(mediaCachePolicy('external-preview')).toEqual({
      cacheControl: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
      cf: {
        cacheEverything: true,
        cacheTtl: 86400,
        cacheTtlByStatus: {
          '200-299': 86400,
          '403': 300,
          '404': 300,
          '500-599': 0
        }
      }
    })
  })

  it('uses shorter edge TTL for library cover proxies', () => {
    expect(mediaCachePolicy('external-library')).toEqual({
      cacheControl: 'public, max-age=3600, stale-while-revalidate=86400',
      cf: {
        cacheEverything: true,
        cacheTtl: 3600,
        cacheTtlByStatus: {
          '200-299': 3600,
          '403': 300,
          '404': 300,
          '500-599': 0
        }
      }
    })
  })

  it('uses a short TTL for negative external cover responses', () => {
    expect(mediaCachePolicy('external-negative')).toEqual({
      cacheControl: 'public, max-age=300'
    })
  })
})
