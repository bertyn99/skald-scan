import { describe, expect, it } from 'vitest'

import { resumePage } from '../utils/resume-reading'

describe('resumePage', () => {
  it('rewinds one page so returning readers see context', () => {
    expect(resumePage(12, 40)).toBe(11)
  })

  it('stays on page 1 when that is where they left', () => {
    expect(resumePage(1, 40)).toBe(1)
  })

  it('clamps to the chapter length before rewinding', () => {
    expect(resumePage(99, 20)).toBe(19)
  })

  it('ignores invalid saved pages', () => {
    expect(resumePage(0, 20)).toBe(1)
    expect(resumePage(Number.NaN, 20)).toBe(1)
  })
})
