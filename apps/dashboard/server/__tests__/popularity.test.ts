import { describe, expect, it } from 'vitest'

import { conversionRate, computePopularityScore, passesPopularConfidence } from '@skald-scan/shared'

describe('popularity integration', () => {
  it('hidden manga scores zero regardless of boost', () => {
    const score = computePopularityScore({
      likes: 50,
      libraryCount: 20,
      overlap: 15,
      seed: 0.5,
      override: null,
      seedSetAtMs: Date.now() - 86_400_000,
      hidden: true,
      boostFactor: 3,
      boostUntilMs: Date.now() + 86_400_000,
      nowMs: Date.now()
    })
    expect(score).toBe(0)
  })

  it('conversion never exceeds 1', () => {
    expect(conversionRate(10, 5)).toBe(1)
  })

  it('confidence gate threshold', () => {
    expect(passesPopularConfidence(1, 1)).toBe(false)
    expect(passesPopularConfidence(2, 1)).toBe(true)
  })
})
