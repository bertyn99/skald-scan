import { describe, expect, it } from 'vitest'

import {
  buildMediaVariantR2Key,
  MediaCdnQueryError,
  parseMediaCdnQuery
} from '../utils/image-optimization'

describe('parseMediaCdnQuery', () => {
  it('returns null when no transform is requested', () => {
    expect(parseMediaCdnQuery({})).toBeNull()
  })

  it('parses allowlisted IPX-style params', () => {
    expect(parseMediaCdnQuery({ w: '800', q: '90', f: 'webp', fit: 'scale-down' })).toEqual({
      width: 800,
      quality: 90,
      format: 'webp',
      fit: 'scale-down'
    })
  })

  it('rejects non-allowlisted widths', () => {
    expect(() => parseMediaCdnQuery({ w: '999' })).toThrow(MediaCdnQueryError)
    expect(() => parseMediaCdnQuery({ w: '999' })).toThrow(/400, 800, 1200/)
  })

  it('accepts slow-connection mobile quality', () => {
    expect(parseMediaCdnQuery({ w: '800', q: '70' })).toEqual({
      width: 800,
      quality: 70,
      format: 'webp',
      fit: 'scale-down'
    })
  })

  it('rejects non-allowlisted quality', () => {
    expect(() => parseMediaCdnQuery({ w: '800', q: '85' })).toThrow(MediaCdnQueryError)
  })

  it('rejects q without w', () => {
    expect(() => parseMediaCdnQuery({ q: '80' })).toThrow(/q requires w/)
  })
})

describe('buildMediaVariantR2Key', () => {
  it('uses ingest key for default quality', () => {
    expect(buildMediaVariantR2Key('manga/m/chapters/c/pages/1.webp', 800, 80))
      .toBe('manga/m/chapters/c/pages/1_800w.webp')
  })

  it('suffixes quality when non-default', () => {
    expect(buildMediaVariantR2Key('manga/m/chapters/c/pages/1.webp', 800, 90))
      .toBe('manga/m/chapters/c/pages/1_800w_q90.webp')
  })
})
