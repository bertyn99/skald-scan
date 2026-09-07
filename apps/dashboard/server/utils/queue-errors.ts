/** Stored on failed Jobs that Cloudflare will redeliver after a 429 cooldown. */
export const RATE_LIMITED_RETRY_REASON = 'rate-limited'

function toEpochMs(value: Date | number | null | undefined): number | null {
  if (value == null) {
    return null
  }
  const ms = value instanceof Date ? value.getTime() : Number(value)
  return Number.isFinite(ms) ? ms : null
}

/**
 * True while Cloudflare still owes a redelivery for a rate-limited download.
 * Reclaim must not treat this as an abandoned Job or it will enqueue a duplicate.
 */
export function isRateLimitedQueueRetryPending(
  job: {
    status: string
    retryReason?: string | null
    retryAfterSeconds?: number | null
    processedAt?: Date | number | null
    claimedAt?: Date | number | null
  },
  now: number
): boolean {
  if (job.status !== 'failed') {
    return false
  }
  if (job.retryReason !== RATE_LIMITED_RETRY_REASON) {
    return false
  }
  const delaySeconds = job.retryAfterSeconds
  if (typeof delaySeconds !== 'number' || !Number.isFinite(delaySeconds) || delaySeconds <= 0) {
    return true
  }
  const originMs = toEpochMs(job.processedAt) ?? toEpochMs(job.claimedAt)
  if (originMs == null) {
    return true
  }
  return now < originMs + delaySeconds * 1000
}

export class QueueRetryAfterError extends Error {
  constructor(
    message: string,
    public readonly delaySeconds: number
  ) {
    super(message)
    this.name = 'QueueRetryAfterError'
  }
}
