import { describe, expect, it } from 'vitest'

import {
  RATE_LIMITED_RETRY_REASON,
  isRateLimitedQueueRetryPending
} from '../utils/queue-errors.ts'

describe('isRateLimitedQueueRetryPending', () => {
  const now = 1_000_000

  it('holds the Chapter while Cloudflare still owes a 429 redelivery', () => {
    expect(isRateLimitedQueueRetryPending({
      status: 'failed',
      retryReason: RATE_LIMITED_RETRY_REASON,
      retryAfterSeconds: 60,
      processedAt: now - 5_000
    }, now)).toBe(true)
  })

  it('releases after the retry-after window so a lost message can be reclaimed', () => {
    expect(isRateLimitedQueueRetryPending({
      status: 'failed',
      retryReason: RATE_LIMITED_RETRY_REASON,
      retryAfterSeconds: 60,
      processedAt: now - 61_000
    }, now)).toBe(false)
  })

  it('ignores ordinary failed Jobs', () => {
    expect(isRateLimitedQueueRetryPending({
      status: 'failed',
      processedAt: now
    }, now)).toBe(false)
  })
})
