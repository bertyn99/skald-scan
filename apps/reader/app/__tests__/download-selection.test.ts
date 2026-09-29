import { describe, expect, it } from 'vitest'

import {
  chapterIdsFromCurrent,
  pendingDownloadIds,
  undownloadedChapterIds
} from '../utils/download-selection'

describe('pendingDownloadIds', () => {
  it('drops chapters already saved on this device', () => {
    expect(pendingDownloadIds(['c1', 'c2', 'c3'], ['c2'])).toEqual(['c1', 'c3'])
  })
})

describe('undownloadedChapterIds', () => {
  it('selects every chapter that is not cached', () => {
    expect(undownloadedChapterIds(['c1', 'c2', 'c3'], new Set(['c1']))).toEqual(['c2', 'c3'])
  })
})

describe('chapterIdsFromCurrent', () => {
  it('keeps the current chapter and everything after it', () => {
    expect(chapterIdsFromCurrent(['c1', 'c2', 'c3'], 'c2')).toEqual(['c2', 'c3'])
  })

  it('returns the full list when the current chapter is unknown', () => {
    expect(chapterIdsFromCurrent(['c1', 'c2'], 'missing')).toEqual(['c1', 'c2'])
  })
})
