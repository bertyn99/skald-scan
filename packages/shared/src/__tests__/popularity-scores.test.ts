import {
  computePopularityScore,
  computeTrendingScore,
  conversionRate,
  engagementScore,
  passesPopularConfidence,
  seedSoftCap
} from '../popularity/scores'
import { describe, expect, it } from 'vitest'

describe('popularity scores', () => {
  it('clamps conversion to [0, 1]', () => {
    expect(conversionRate(5, 10)).toBe(0.5)
    expect(conversionRate(20, 10)).toBe(1)
    expect(conversionRate(0, 0)).toBe(0)
  })

  it('rewards library conversion at equal likes', () => {
    const low = engagementScore(100, 50, 50)
    const high = engagementScore(100, 50, 100)
    expect(high).toBeGreaterThan(low)
  })

  it('zeros popularity when hidden', () => {
    const score = computePopularityScore({
      likes: 100,
      libraryCount: 50,
      overlap: 40,
      seed: 0.8,
      override: null,
      seedSetAtMs: Date.now() - 86_400_000,
      hidden: true,
      boostFactor: 2,
      boostUntilMs: Date.now() + 86_400_000,
      nowMs: Date.now()
    })
    expect(score).toBe(0)
  })

  it('computes trending without seed', () => {
    const score = computeTrendingScore(10, 5, 4)
    expect(score).toBeGreaterThan(0)
  })

  it('applies confidence gate', () => {
    expect(passesPopularConfidence(2, 0)).toBe(false)
    expect(passesPopularConfidence(2, 1)).toBe(true)
  })

  it('softCap decreases with engagement', () => {
    expect(seedSoftCap(0)).toBe(1)
    expect(seedSoftCap(24)).toBeLessThan(seedSoftCap(6))
  })
})
