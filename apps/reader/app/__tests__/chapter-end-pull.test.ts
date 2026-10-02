import { describe, expect, it } from 'vitest'

import {
  CHAPTER_END_PULL_THRESHOLD,
  chapterEndPullContentTransform,
  chapterEndPullProgress,
  forwardPullDelta,
  isAtContentEnd,
  rubberBandPull,
  shouldClaimChapterEndGesture,
  shouldCommitChapterEndPull
} from '../utils/chapter-end-pull'

describe('rubberBandPull', () => {
  it('applies resistance so the content lags behind the finger', () => {
    expect(rubberBandPull(100, 0.45)).toBe(45)
    expect(rubberBandPull(0)).toBe(0)
    expect(rubberBandPull(-20)).toBe(0)
  })
})

describe('chapterEndPullProgress', () => {
  it('fills from 0 to 1 against the commit threshold', () => {
    expect(chapterEndPullProgress(0)).toBe(0)
    expect(chapterEndPullProgress(CHAPTER_END_PULL_THRESHOLD / 2)).toBe(0.5)
    expect(chapterEndPullProgress(CHAPTER_END_PULL_THRESHOLD)).toBe(1)
    expect(chapterEndPullProgress(200)).toBe(1)
  })
})

describe('shouldCommitChapterEndPull', () => {
  it('commits only when the circle is full', () => {
    expect(shouldCommitChapterEndPull(0.99)).toBe(false)
    expect(shouldCommitChapterEndPull(1)).toBe(true)
  })
})

describe('isAtContentEnd', () => {
  it('is true when the viewport sits on the last pixel of the strip', () => {
    expect(isAtContentEnd({ scroll: 900, client: 100, scrollSize: 1000 })).toBe(true)
    expect(isAtContentEnd({ scroll: 800, client: 100, scrollSize: 1000 })).toBe(false)
  })

  it('treats a short Android overscroll shortfall as the end', () => {
    expect(isAtContentEnd({ scroll: 884, client: 100, scrollSize: 1000 })).toBe(true)
    expect(isAtContentEnd({ scroll: 883, client: 100, scrollSize: 1000 })).toBe(false)
  })
})

describe('shouldClaimChapterEndGesture', () => {
  it('claims the first extra pixel at the end so Android can preventDefault', () => {
    expect(shouldClaimChapterEndGesture({ atEnd: true, forward: 1, pulling: false })).toBe(true)
    expect(shouldClaimChapterEndGesture({ atEnd: false, forward: 40, pulling: false })).toBe(false)
    expect(shouldClaimChapterEndGesture({ atEnd: false, forward: 40, pulling: true })).toBe(true)
  })
})

describe('forwardPullDelta', () => {
  it('counts an upward drag as forward on the y axis', () => {
    expect(forwardPullDelta({ dx: 0, dy: -40, axis: 'y' })).toBe(40)
  })

  it('counts a leftward drag as forward on the x axis', () => {
    expect(forwardPullDelta({ dx: -40, dy: 0, axis: 'x' })).toBe(40)
  })
})

describe('chapterEndPullContentTransform', () => {
  it('shifts the strip along the reading axis', () => {
    expect(chapterEndPullContentTransform(12, 'y')).toBe('translate3d(0, -12.0px, 0)')
    expect(chapterEndPullContentTransform(12, 'x')).toBe('translate3d(-12.0px, 0, 0)')
    expect(chapterEndPullContentTransform(0, 'y')).toBeUndefined()
  })
})
