import { describe, expect, it } from 'vitest'

import {
  finalizeSearchResults,
  localeTitlesFrom,
  mergeLocaleTitles,
  withLocaleTitles
} from '../../utils/search'
import type { SourceSearchResult } from '../../types'

function baseResult(overrides: Partial<SourceSearchResult> = {}): SourceSearchResult {
  return {
    id: '1',
    title: 'Solo Leveling',
    description: null,
    coverUrl: null,
    status: null,
    tags: [],
    ...overrides
  }
}

describe('localeTitlesFrom', () => {
  it('builds a single-locale map', () => {
    expect(localeTitlesFrom('One Piece', 'en')).toEqual({ en: 'One Piece' })
  })

  it('returns empty map for blank titles', () => {
    expect(localeTitlesFrom('   ')).toEqual({})
  })
})

describe('mergeLocaleTitles', () => {
  it('merges maps and skips empty values', () => {
    expect(mergeLocaleTitles({ en: 'Solo Leveling' }, { ja: '俺レベ' }, { ko: '  ' }))
      .toEqual({ en: 'Solo Leveling', ja: '俺レベ' })
  })
})

describe('withLocaleTitles', () => {
  it('preserves provider-supplied localeTitles', () => {
    const result = withLocaleTitles(baseResult({
      localeTitles: { en: 'Solo Leveling', ja: '俺だけレベルアップな件' }
    }))
    expect(result.localeTitles).toEqual({
      en: 'Solo Leveling',
      ja: '俺だけレベルアップな件'
    })
  })

  it('defaults to en from display title', () => {
    const result = withLocaleTitles(baseResult())
    expect(result.localeTitles).toEqual({ en: 'Solo Leveling' })
  })

  it('uses custom default locale', () => {
    const result = withLocaleTitles(baseResult({ title: 'One Piece' }), 'fr')
    expect(result.localeTitles).toEqual({ fr: 'One Piece' })
  })
})

describe('finalizeSearchResults', () => {
  it('normalizes every result in a batch', () => {
    const results = finalizeSearchResults([
      baseResult(),
      baseResult({ id: '2', title: 'Tower of God', localeTitles: { en: 'Tower of God', ko: '신의 탑' } })
    ])

    expect(results[0]?.localeTitles).toEqual({ en: 'Solo Leveling' })
    expect(results[1]?.localeTitles).toEqual({ en: 'Tower of God', ko: '신의 탑' })
  })
})
