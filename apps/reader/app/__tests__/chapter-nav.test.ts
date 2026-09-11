import { describe, expect, it } from 'vitest'

import { adjacentChapterIds, chapterPickerHref } from '../utils/chapter-nav'

const chapters = [
  { id: 'c3', chapterNumber: 3 },
  { id: 'c1', chapterNumber: 1 },
  { id: 'c2', chapterNumber: 2 }
]

describe('adjacentChapterIds', () => {
  it('sorts by chapter number before picking neighbors', () => {
    expect(adjacentChapterIds(chapters, 'c2')).toEqual({
      prevId: 'c1',
      nextId: 'c3',
      index: 1
    })
  })

  it('returns nulls at the ends', () => {
    expect(adjacentChapterIds(chapters, 'c1').prevId).toBeNull()
    expect(adjacentChapterIds(chapters, 'c3').nextId).toBeNull()
  })

  it('returns -1 when the chapter is unknown', () => {
    expect(adjacentChapterIds(chapters, 'missing')).toEqual({
      prevId: null,
      nextId: null,
      index: -1
    })
  })
})

describe('chapterPickerHref', () => {
  it('builds the read route', () => {
    expect(chapterPickerHref('m1', 'c2')).toBe('/read/m1/c2')
  })
})
