import { describe, expect, it } from 'vitest'

import { ImageQuality } from '../constants'
import {
  coverPath,
  coverUrl,
  externalPreviewUrl,
  MEDIA_QUALITY_WIDTHS,
  MEDIA_SLOW_CONNECTION_QUALITY,
  isSlowPageNetwork,
  mediaQuery,
  pageUrl,
  resolveAdaptivePageQuality
} from '../utils/media-urls'

describe('mediaQuery', () => {
  it('emits allowlisted IPX params in w, q, f, fit order', () => {
    expect(mediaQuery({ w: 800, q: 90, f: 'webp', fit: 'scale-down' }))
      .toBe('?w=800&q=90&f=webp&fit=scale-down')
  })

  it('omits the query string when no transform is requested', () => {
    expect(mediaQuery({})).toBe('')
  })

  it('emits only the provided keys', () => {
    expect(mediaQuery({ w: 400 })).toBe('?w=400')
  })
})

describe('pageUrl', () => {
  it('builds the dashboard media CDN page path', () => {
    expect(pageUrl({
      mangaId: 'm1',
      chapterId: 'c1',
      page: 3,
      via: 'dashboard',
      w: 800
    })).toBe('/api/manga/m1/chapters/c1/pages/3?w=800')
  })

  it('builds the reader BFF page path', () => {
    expect(pageUrl({
      mangaId: 'm1',
      chapterId: 'c1',
      page: 3,
      via: 'reader',
      w: 400
    })).toBe('/api/pages/m1/c1/3?w=400')
  })
})

describe('coverUrl', () => {
  it('returns the canonical cover path when a stored cover exists', () => {
    expect(coverUrl('m1', 'https://cdn.example.com/cover.jpg'))
      .toBe('/api/manga/m1/cover')
    expect(coverPath('m1')).toBe('/api/manga/m1/cover')
  })

  it('returns null when there is no stored cover', () => {
    expect(coverUrl('m1', null)).toBeNull()
    expect(coverUrl('m1')).toBeNull()
  })
})

describe('externalPreviewUrl', () => {
  it('proxies absolute cover URLs through the external cover endpoint', () => {
    expect(externalPreviewUrl('https://cdn.example.com/a.jpg'))
      .toBe('/api/cover/external?url=https%3A%2F%2Fcdn.example.com%2Fa.jpg')
  })

  it('returns null for missing or relative covers', () => {
    expect(externalPreviewUrl(null)).toBeNull()
    expect(externalPreviewUrl('/api/manga/m1/cover')).toBeNull()
  })
})

describe('isSlowPageNetwork', () => {
  it('treats Save-Data as slow regardless of effectiveType', () => {
    expect(isSlowPageNetwork({ effectiveType: '4g', saveData: true })).toBe(true)
  })

  it('treats 3G as slow and 4G as not', () => {
    expect(isSlowPageNetwork({ effectiveType: '3g' })).toBe(true)
    expect(isSlowPageNetwork({ effectiveType: '4g' })).toBe(false)
  })
})

describe('resolveAdaptivePageQuality', () => {
  it('lowers encode quality on mobile 3G at Standard preset', () => {
    expect(resolveAdaptivePageQuality({
      mobile: true,
      effectiveType: '3g',
      imageQuality: ImageQuality.Standard
    })).toBe(MEDIA_SLOW_CONNECTION_QUALITY)
  })

  it('keeps CDN default on mobile 4G', () => {
    expect(resolveAdaptivePageQuality({
      mobile: true,
      effectiveType: '4g',
      imageQuality: ImageQuality.Standard
    })).toBeUndefined()
  })

  it('uses the slow preset when Save-Data is enabled on desktop', () => {
    expect(resolveAdaptivePageQuality({
      mobile: false,
      effectiveType: '4g',
      saveData: true,
      imageQuality: ImageQuality.Standard
    })).toBe(MEDIA_SLOW_CONNECTION_QUALITY)
  })

  it('does not override an explicit High quality preset', () => {
    expect(resolveAdaptivePageQuality({
      mobile: true,
      effectiveType: '3g',
      imageQuality: ImageQuality.High
    })).toBeUndefined()
  })

  it('does not override an explicit Low quality preset', () => {
    expect(resolveAdaptivePageQuality({
      mobile: true,
      effectiveType: '3g',
      saveData: true,
      imageQuality: ImageQuality.Low
    })).toBeUndefined()
  })

  it('keeps CDN default on desktop 3G without Save-Data', () => {
    expect(resolveAdaptivePageQuality({
      mobile: false,
      effectiveType: '3g'
    })).toBeUndefined()
  })

  it('skips adaptive quality for offline cache reads', () => {
    expect(resolveAdaptivePageQuality({
      mobile: true,
      effectiveType: '2g',
      offline: true
    })).toBeUndefined()
  })
})

describe('MEDIA_QUALITY_WIDTHS', () => {
  it('maps reader quality presets to allowlisted widths', () => {
    expect(MEDIA_QUALITY_WIDTHS[ImageQuality.Low]).toBe(400)
    expect(MEDIA_QUALITY_WIDTHS[ImageQuality.Standard]).toBe(800)
    expect(MEDIA_QUALITY_WIDTHS[ImageQuality.High]).toBe(1200)
  })
})
