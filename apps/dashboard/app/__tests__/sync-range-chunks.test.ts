import { describe, expect, it } from 'vitest'

import { chunkArray, numericRangeWindows } from '../utils/sync-range-chunks'

describe('chunkArray', () => {
  it('splits items into batches of the given size', () => {
    expect(chunkArray(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e']
    ])
  })
})

describe('numericRangeWindows', () => {
  it('keeps a short range as one window', () => {
    expect(numericRangeWindows(1, 10)).toEqual([{ fromChapter: 1, toChapter: 10 }])
  })

  it('splits a long One Piece-scale range into windows of 50', () => {
    const windows = numericRangeWindows(1, 120)
    expect(windows).toEqual([
      { fromChapter: 1, toChapter: 50 },
      { fromChapter: 51, toChapter: 100 },
      { fromChapter: 101, toChapter: 120 }
    ])
  })
})
