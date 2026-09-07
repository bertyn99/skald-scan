import { describe, expect, it } from 'vitest'

import {
  RATE_LIMITED_RETRY_REASON,
  QueueRetryAfterError,
  isRateLimitedQueueRetryPending
} from '../utils/queue-errors'
import {
  assertSourceRequestAllowed,
  handleSourceRateLimitResponse,
  listCooledDownSourceIds,
  listSourceCooldownSeconds,
  MemorySourceRateLimitStore
} from '../utils/source-rate-limit'

describe('MemorySourceRateLimitStore', () => {
  it('returns remaining cooldown from blockedUntil', async () => {
    const store = new MemorySourceRateLimitStore()
    await store.setCooldown('mangadex', 120)

    const remaining = await store.getCooldown('mangadex')
    expect(remaining).toBeGreaterThan(0)
    expect(remaining).toBeLessThanOrEqual(120_000)
  })

  it('limits requests per minute window', async () => {
    const store = new MemorySourceRateLimitStore()
    expect(await store.tryAcquireWindow('mangadex', 2)).toBe(true)
    expect(await store.tryAcquireWindow('mangadex', 2)).toBe(true)
    expect(await store.tryAcquireWindow('mangadex', 2)).toBe(false)
  })
})

describe('assertSourceRequestAllowed', () => {
  it('throws QueueRetryAfterError when source is in cooldown', async () => {
    const store = new MemorySourceRateLimitStore()
    await store.setCooldown('mangadex', 90)

    await expect(assertSourceRequestAllowed('mangadex', store))
      .rejects
      .toBeInstanceOf(QueueRetryAfterError)
  })

  it('cools the Source when the per-minute window is full so later Chapters wait', async () => {
    const store = new MemorySourceRateLimitStore()
    await assertSourceRequestAllowed('mangadex', store, 1)

    await expect(assertSourceRequestAllowed('mangadex', store, 1))
      .rejects
      .toBeInstanceOf(QueueRetryAfterError)

    expect(await store.getCooldown('mangadex')).toBeGreaterThan(0)
    expect(await listCooledDownSourceIds(store, ['mangadex', 'mangapill']))
      .toEqual(new Set(['mangadex']))
  })
})

describe('listSourceCooldownSeconds', () => {
  it('returns remaining cooldown in seconds so send can delay that long', async () => {
    const store = new MemorySourceRateLimitStore()
    await store.setCooldown('mangapill', 600)

    const cooldowns = await listSourceCooldownSeconds(store, ['mangapill', 'mangadex'])

    expect(cooldowns.get('mangapill')).toBeGreaterThanOrEqual(599)
    expect(cooldowns.get('mangapill')).toBeLessThanOrEqual(600)
    expect(cooldowns.has('mangadex')).toBe(false)
  })
})

describe('handleSourceRateLimitResponse', () => {
  it('sets cooldown and throws QueueRetryAfterError on HTTP 429', async () => {
    const store = new MemorySourceRateLimitStore()

    await expect(handleSourceRateLimitResponse('mangadex', store, 429, '30'))
      .rejects
      .toMatchObject({ delaySeconds: 30 })

    expect(await store.getCooldown('mangadex')).toBeGreaterThan(0)
  })

  it('ignores non-429 responses', async () => {
    const store = new MemorySourceRateLimitStore()
    await expect(handleSourceRateLimitResponse('mangadex', store, 500, null))
      .resolves
      .toBeUndefined()
  })
})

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
})
