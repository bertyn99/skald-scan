/**
 * Circuit breaker that tracks consecutive failures per Source.
 * After `threshold` consecutive failures, the Source is skipped for `cooldownMs`.
 * A single success resets the failure counter.
 *
 * Reachability, not kind: a tripped Content Source stays a Content Source.
 */
export class CircuitBreaker {
  private failures = new Map<string, { count: number, blockedUntil: number }>()

  constructor(
    private readonly threshold: number = 3,
    private readonly cooldownMs: number = 60_000
  ) {}

  isTripped(sourceId: string): boolean {
    const entry = this.failures.get(sourceId)
    if (!entry) return false
    if (Date.now() >= entry.blockedUntil) {
      this.failures.delete(sourceId)
      return false
    }
    return entry.count >= this.threshold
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
