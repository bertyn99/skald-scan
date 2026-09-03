/** Stored on failed Jobs that Cloudflare will redeliver after a 429 cooldown. */
export const RATE_LIMITED_RETRY_REASON = 'rate-limited'

export class QueueRetryAfterError extends Error {
  constructor(
    message: string,
    public readonly delaySeconds: number
  ) {
    super(message)
    this.name = 'QueueRetryAfterError'
  }
}
