import { describe, expect, it } from 'vitest'
import {
  buildMetadataMatchKey,
  normalizeAuthorKey,
  pickOriginalTitle
} from '@skald-scan/shared'

import {
  buildMetadataMatchKey as sourceBuildMetadataMatchKey,
  normalizeAuthorKey as sourceNormalizeAuthorKey,
  pickOriginalTitle as sourcePickOriginalTitle
} from '../identity'

describe('identity helpers stay in lock-step with @skald-scan/shared', () => {
  it('pickOriginalTitle matches shared', () => {
    const titles = { en: 'Solo Leveling', ko: '나 혼자만 레벨업', ja: '俺だけレベルアップな件' }
    expect(sourcePickOriginalTitle(titles)).toEqual(pickOriginalTitle(titles))
    expect(sourcePickOriginalTitle(titles, 'ko')).toEqual(pickOriginalTitle(titles, 'ko'))
  })

  it('normalizeAuthorKey matches shared', () => {
    expect(sourceNormalizeAuthorKey('Hong Jacga (Story)')).toBe(normalizeAuthorKey('Hong Jacga (Story)'))
    expect(sourceNormalizeAuthorKey(null)).toBe(normalizeAuthorKey(null))
  })

  it('buildMetadataMatchKey matches shared', () => {
    expect(sourceBuildMetadataMatchKey('Hong Jacga', 2020)).toBe(buildMetadataMatchKey('Hong Jacga', 2020))
    expect(sourceBuildMetadataMatchKey('Hong Jacga', null)).toBe(buildMetadataMatchKey('Hong Jacga', null))
  })
})
