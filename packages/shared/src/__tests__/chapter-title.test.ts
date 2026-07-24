import { describe, expect, it } from 'vitest'

import { formatChapterNumber, normalizeChapterTitle } from '../utils/chapter-title'

describe('formatChapterNumber', () => {
  it('formats integers without padding or trailing zeros', () => {
    expect(formatChapterNumber(1)).toBe('1')
    expect(formatChapterNumber(12)).toBe('12')
  })

  it('keeps fractional chapters', () => {
    expect(formatChapterNumber(5.5)).toBe('5.5')
  })
})

describe('normalizeChapterTitle', () => {
  it('normalizes provider chapter labels to Chapter N', () => {
    expect(normalizeChapterTitle(1, 'Ch.001')).toBe('Chapter 1')
    expect(normalizeChapterTitle(1, 'Chapter 1')).toBe('Chapter 1')
    expect(normalizeChapterTitle(1, 'chapter_001')).toBe('Chapter 1')
    expect(normalizeChapterTitle(1, 'c005')).toBe('Chapter 1')
    expect(normalizeChapterTitle(1, '1')).toBe('Chapter 1')
    expect(normalizeChapterTitle(1, null)).toBe('Chapter 1')
  })

  it('preserves meaningful subtitles', () => {
    expect(normalizeChapterTitle(1, 'Chapter 1: The Beginning')).toBe('Chapter 1: The Beginning')
    expect(normalizeChapterTitle(2, 'Ch.002 - Reunion')).toBe('Chapter 2: Reunion')
    expect(normalizeChapterTitle(3, 'The Duel')).toBe('Chapter 3: The Duel')
  })

  it('handles decimal chapter numbers', () => {
    expect(normalizeChapterTitle(5.5, 'Ch. 5.5')).toBe('Chapter 5.5')
  })
})
