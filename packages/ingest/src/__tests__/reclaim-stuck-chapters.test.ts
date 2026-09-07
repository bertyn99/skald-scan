import { describe, expect, it } from 'vitest'

import { RATE_LIMITED_RETRY_REASON } from '../utils/queue-errors.ts'
import { shouldReclaimChapter } from '../utils/reclaim-policy.ts'

describe('shouldReclaimChapter', () => {
  const now = 1_700_000_000_000

  it('does not reclaim while a rate-limited Job is waiting for Cloudflare retry-after', () => {
    expect(shouldReclaimChapter({
      updatedAt: now - 20_000,
      now,
      jobs: [{
        status: 'failed',
        claimedAt: now - 15_000,
        processedAt: now - 5_000,
        retryReason: RATE_LIMITED_RETRY_REASON,
        retryAfterSeconds: 60
      }]
    })).toBe(false)
  })

  it('reclaims an ordinary failed Job so the slot can be admitted again', () => {
    expect(shouldReclaimChapter({
      updatedAt: now - 20_000,
      now,
      jobs: [{
        status: 'failed',
        claimedAt: now - 15_000,
        processedAt: now - 5_000
      }]
    })).toBe(true)
  })

  it('reclaims after the retry-after window so a lost 429 message can be recovered', () => {
    expect(shouldReclaimChapter({
      updatedAt: now - 80_000,
      now,
      jobs: [{
        status: 'failed',
        claimedAt: now - 70_000,
        processedAt: now - 61_000,
        retryReason: RATE_LIMITED_RETRY_REASON,
        retryAfterSeconds: 60
      }]
    })).toBe(true)
  })
})
