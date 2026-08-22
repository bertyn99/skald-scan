/**
 * Circuit breaker that tracks consecutive failures per Source.
 * After `threshold` consecutive failures, the Source is skipped for `cooldownMs`.
 * A single success resets the failure counter.
 *
 * Reachability, not kind: a tripped Content Source stays a Content Source.
 */
export type CircuitBreakerStatus = {
  failureCount: number
  threshold: number
  cooldownMs: number
  isOpen: boolean
  blockedUntil: number | null
  retryAfterMs: number | null
}

export class CircuitBreaker {
  private failures = new Map<string, { count: number, blockedUntil: number }>()

  constructor(
    readonly threshold: number = 3,
    readonly cooldownMs: number = 60_000
  ) {}

  isTripped(sourceId: string): boolean {
    return this.getStatus(sourceId).isOpen
  }

  getStatus(sourceId: string, now = Date.now()): CircuitBreakerStatus {
    const entry = this.failures.get(sourceId)
    if (!entry) {
      return {
        failureCount: 0,
        threshold: this.threshold,
        cooldownMs: this.cooldownMs,
        isOpen: false,
        blockedUntil: null,
        retryAfterMs: null
      }
    }

    if (now >= entry.blockedUntil && entry.blockedUntil > 0) {
      this.failures.delete(sourceId)
      return {
        failureCount: 0,
        threshold: this.threshold,
        cooldownMs: this.cooldownMs,
        isOpen: false,
        blockedUntil: null,
        retryAfterMs: null
      }
    }

    const isOpen = entry.count >= this.threshold && entry.blockedUntil > now
    const retryAfterMs = isOpen ? Math.max(0, entry.blockedUntil - now) : null

    return {
      failureCount: entry.count,
      threshold: this.threshold,
      cooldownMs: this.cooldownMs,
      isOpen,
      blockedUntil: isOpen ? entry.blockedUntil : null,
      retryAfterMs
    }
  }

  recordFailure(sourceId: string): void {
    const entry = this.failures.get(sourceId) ?? { count: 0, blockedUntil: 0 }
    entry.count += 1
    if (entry.count >= this.threshold) {
      entry.blockedUntil = Date.now() + this.cooldownMs
    }
    this.failures.set(sourceId, entry)
  }

  recordSuccess(sourceId: string): void {
    this.failures.delete(sourceId)
  }
}
