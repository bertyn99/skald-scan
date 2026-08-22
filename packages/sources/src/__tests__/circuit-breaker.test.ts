import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CircuitBreaker } from '../circuit-breaker'

describe('CircuitBreaker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-22T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports idle status when no failures recorded', () => {
    const breaker = new CircuitBreaker(3, 60_000)

    expect(breaker.getStatus('mangadex')).toEqual({
      failureCount: 0,
      threshold: 3,
      cooldownMs: 60_000,
      isOpen: false,
      blockedUntil: null,
      retryAfterMs: null
    })
  })

  it('opens after threshold failures and exposes retry delay', () => {
    const breaker = new CircuitBreaker(3, 60_000)

    breaker.recordFailure('comick')
    breaker.recordFailure('comick')
    expect(breaker.getStatus('comick')).toMatchObject({
      failureCount: 2,
      isOpen: false,
      retryAfterMs: null
    })

    breaker.recordFailure('comick')
    expect(breaker.getStatus('comick')).toMatchObject({
      failureCount: 3,
      isOpen: true,
      blockedUntil: Date.now() + 60_000,
      retryAfterMs: 60_000
    })

    vi.advanceTimersByTime(25_000)
    expect(breaker.getStatus('comick')).toMatchObject({
      isOpen: true,
      retryAfterMs: 35_000
    })
  })

  it('clears open state after cooldown expires', () => {
    const breaker = new CircuitBreaker(2, 10_000)

    breaker.recordFailure('japscan')
    breaker.recordFailure('japscan')
    expect(breaker.isTripped('japscan')).toBe(true)

    vi.advanceTimersByTime(10_000)
    expect(breaker.getStatus('japscan')).toMatchObject({
      failureCount: 0,
      isOpen: false,
      retryAfterMs: null
    })
  })
})
