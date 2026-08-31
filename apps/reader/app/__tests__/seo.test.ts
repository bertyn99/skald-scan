import { describe, expect, it } from 'vitest'

import { absoluteMangaCoverUrl, DEFAULT_OG_IMAGE, seoDescription } from '../utils/seo'

describe('absoluteMangaCoverUrl', () => {
  it('builds an absolute dashboard cover URL without calling Nuxt composables', () => {
    expect(absoluteMangaCoverUrl('m1', '/api/manga/m1/cover', 'http://localhost:3000/'))
      .toBe('http://localhost:3000/api/manga/m1/cover')
  })

  it('returns null when the title has no stored cover', () => {
    expect(absoluteMangaCoverUrl('m1', null, 'http://localhost:3000')).toBeNull()
  })
})

describe('DEFAULT_OG_IMAGE', () => {
  it('points at the public atmosphere jpeg with explicit dimensions', () => {
    expect(DEFAULT_OG_IMAGE.url).toBe('/ember-raven-hero-atmosphere.jpg')
    expect(DEFAULT_OG_IMAGE.width).toBe(1584)
    expect(DEFAULT_OG_IMAGE.height).toBe(672)
  })
})

describe('seoDescription', () => {
  it('uses the fallback when the description is empty', () => {
    expect(seoDescription('  ', 'Read Psyren on Skald Scan.')).toBe('Read Psyren on Skald Scan.')
  })
})
