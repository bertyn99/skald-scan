import { describe, expect, it } from 'vitest'

import {
  NEXT_CHAPTER_PREFETCH_PAGES,
  pageLoadWindow,
  shouldLoadPage,
  shouldPreloadNextChapter
} from '../utils/page-load-window'

describe('pageLoadWindow', () => {
  it('loads current, one behind, and two ahead', () => {
    expect(pageLoadWindow({ currentPage: 10, totalPages: 40 })).toEqual({
      from: 9,
      to: 12
    })
  })

  it('clamps at the start of the chapter', () => {
    expect(pageLoadWindow({ currentPage: 1, totalPages: 20 })).toEqual({
      from: 1,
      to: 3
    })
  })

  it('clamps at the end of the chapter', () => {
    expect(pageLoadWindow({ currentPage: 20, totalPages: 20 })).toEqual({
      from: 19,
      to: 20
    })
  })

  it('shrinks to current plus one on Save-Data', () => {
    expect(pageLoadWindow({
      currentPage: 10,
      totalPages: 40,
      saveData: true
    })).toEqual({
      from: 10,
      to: 11
    })
  })

  it('shrinks the same way on a slow connection', () => {
    expect(pageLoadWindow({
      currentPage: 10,
      totalPages: 40,
      slow: true
    })).toEqual({
      from: 10,
      to: 11
    })
  })
})

describe('shouldLoadPage', () => {
  it('does not load pages outside the window', () => {
    expect(shouldLoadPage(8, 10, 40)).toBe(false)
    expect(shouldLoadPage(13, 10, 40)).toBe(false)
    expect(shouldLoadPage(10, 10, 40)).toBe(true)
    expect(shouldLoadPage(12, 10, 40)).toBe(true)
  })
})

describe('shouldPreloadNextChapter', () => {
  it('waits until the last five pages', () => {
    expect(shouldPreloadNextChapter(15, 20)).toBe(false)
    expect(shouldPreloadNextChapter(16, 20)).toBe(true)
    expect(shouldPreloadNextChapter(20, 20)).toBe(true)
  })
})

describe('NEXT_CHAPTER_PREFETCH_PAGES', () => {
  it('only warms the start of the next chapter', () => {
    expect(NEXT_CHAPTER_PREFETCH_PAGES).toBe(2)
  })
})
