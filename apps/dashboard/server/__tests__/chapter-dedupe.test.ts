import { describe, expect, it } from 'vitest'

import { ChapterStatus } from '@skald-scan/shared'

import type { ChapterPruneRow } from '../queries/chapters'
import {
  collectDuplicateChapterIdsToPrune,
  pickPreferredSourceChapter,
  selectPreferredSourceChaptersBySlot
} from '../utils/chapter-dedupe'

function row(
  partial: Partial<ChapterPruneRow> & Pick<ChapterPruneRow, 'id' | 'chapterNumber'>
): ChapterPruneRow {
  return {
    title: null,
    language: 'en',
    status: ChapterStatus.Pending,
    pagesCount: 0,
    sourceId: 'mangadex',
    ...partial
  }
}

describe('pickPreferredSourceChapter', () => {
  it('prefers available chapters over unavailable scanlations', () => {
    const preferred = pickPreferredSourceChapter([
      { id: 'a', pagesCount: 20, isUnavailable: true },
      { id: 'b', pagesCount: 10, isUnavailable: false }
    ])
    expect(preferred.id).toBe('b')
  })

  it('prefers higher page counts among available candidates', () => {
    const preferred = pickPreferredSourceChapter([
      { id: 'a', pagesCount: 12, isUnavailable: false },
      { id: 'b', pagesCount: 30, isUnavailable: false }
    ])
    expect(preferred.id).toBe('b')
  })
})

describe('selectPreferredSourceChaptersBySlot', () => {
  it('keeps one chapter per number+language, preferring a downloadable scanlation', () => {
    const selected = selectPreferredSourceChaptersBySlot([
      { id: 'en-dead', chapterNumber: 1, language: 'en', pagesCount: 20, isUnavailable: true },
      { id: 'en-live', chapterNumber: 1, language: 'en', pagesCount: 18, isUnavailable: false },
      { id: 'en-other', chapterNumber: 1, language: 'en', pagesCount: 12, isUnavailable: false },
      { id: 'fr-1', chapterNumber: 1, language: 'fr', pagesCount: 18, isUnavailable: false },
      { id: 'en-2', chapterNumber: 2, language: 'en', pagesCount: 10, isUnavailable: false }
    ])

    expect(selected.map(ch => ch.id).sort()).toEqual(['en-2', 'en-live', 'fr-1'])
  })
})

describe('collectDuplicateChapterIdsToPrune', () => {
  it('keeps one row per slot when no available chapter exists', () => {
    const pruneIds = collectDuplicateChapterIdsToPrune([
      row({ id: 'a', chapterNumber: 1, status: ChapterStatus.Pending, pagesCount: 20 }),
      row({ id: 'b', chapterNumber: 1, status: ChapterStatus.Pending, pagesCount: 18 }),
      row({ id: 'c', chapterNumber: 1, status: ChapterStatus.Unavailable, pagesCount: 0 })
    ])

    expect(pruneIds.sort()).toEqual(['b', 'c'])
  })

  it('prunes awaiting-pages clones when an available sibling exists', () => {
    const pruneIds = collectDuplicateChapterIdsToPrune([
      row({ id: 'keep', chapterNumber: 2, status: ChapterStatus.Available, pagesCount: 24 }),
      row({ id: 'drop', chapterNumber: 2, status: ChapterStatus.Pending, pagesCount: 24 })
    ])

    expect(pruneIds).toEqual(['drop'])
  })

  it('prunes unavailable clones when an available sibling already covers the slot', () => {
    const pruneIds = collectDuplicateChapterIdsToPrune([
      row({ id: 'keep', chapterNumber: 2, status: ChapterStatus.Available, pagesCount: 27 }),
      row({ id: 'ghost', chapterNumber: 2, status: ChapterStatus.Unavailable, pagesCount: 0 })
    ])

    expect(pruneIds).toEqual(['ghost'])
  })

  it('prunes empty Available stubs instead of keeping them over a Pending row', () => {
    const pruneIds = collectDuplicateChapterIdsToPrune([
      row({ id: 'ghost', chapterNumber: 21, status: ChapterStatus.Available, pagesCount: 0 }),
      row({ id: 'fill', chapterNumber: 21, status: ChapterStatus.Pending, pagesCount: 0, sourceId: 'mangahere' })
    ])

    expect(pruneIds).toEqual(['ghost'])
  })

  it('ignores unique slots', () => {
    const pruneIds = collectDuplicateChapterIdsToPrune([
      row({ id: 'a', chapterNumber: 1 }),
      row({ id: 'b', chapterNumber: 2 })
    ])

    expect(pruneIds).toEqual([])
  })
})
