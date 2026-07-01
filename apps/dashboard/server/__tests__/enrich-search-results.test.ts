import { describe, expect, it } from 'vitest'

import { groupSearchResults, type EnrichedSearchResult } from '../utils/enrich-search-results'

function entry(overrides: Partial<EnrichedSearchResult> & Pick<EnrichedSearchResult, 'sourceId' | 'id' | 'title'>): EnrichedSearchResult {
  return {
    description: null,
    coverUrl: null,
    status: null,
    tags: [],
    sourceName: overrides.sourceId,
    originalTitle: null,
    originalLang: null,
    availableLocales: [],
    chapterCount: null,
    author: null,
    startYear: null,
    metadataMatchKey: null,
    matchKey: null,
    ...overrides
  }
}

describe('groupSearchResults', () => {
  it('merges different English titles via shared author+year metadata', () => {
    const groups = groupSearchResults([
      entry({
        sourceId: 'comick',
        id: '1',
        title: 'The Stellar Swordmaster',
        matchKey: 'thestellarswordmaster',
        author: 'Hong Jacga',
        startYear: 2020,
        metadataMatchKey: 'hongjacga|2020'
      }),
      entry({
        sourceId: 'asurascans',
        id: '2',
        title: 'Star-Embracing Swordmaster',
        matchKey: 'starembracingswordmaster',
        author: 'Hong Jacga',
        startYear: 2020,
        metadataMatchKey: 'hongjacga|2020'
      }),
      entry({
        sourceId: 'anilist',
        id: '3',
        title: 'The Stellar Swordmaster',
        matchKey: '별을품은소드마스터',
        originalTitle: '별을 품은 소드마스터',
        originalLang: 'ko',
        author: 'Hong Jacga',
        startYear: 2020,
        metadataMatchKey: 'hongjacga|2020'
      })
    ])

    expect(groups).toHaveLength(1)
    expect(groups[0]!.entries).toHaveLength(3)
    expect(groups[0]!.metadataMatchKey).toBe('hongjacga|2020')
  })

  it('keeps separate groups when metadata differs', () => {
    const groups = groupSearchResults([
      entry({
        sourceId: 'a',
        id: '1',
        title: 'Solo Leveling',
        matchKey: 'sololeveling',
        author: 'Chugong',
        startYear: 2016,
        metadataMatchKey: 'chugong|2016'
      }),
      entry({
        sourceId: 'b',
        id: '2',
        title: 'Tower of God',
        matchKey: 'towerofgod',
        author: 'SIU',
        startYear: 2010,
        metadataMatchKey: 'siu|2010'
      })
    ])

    expect(groups).toHaveLength(2)
  })
})
