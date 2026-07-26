import {
  assertLikeWriteAllowed,
  createEngagementRateLimitStore,
  LIKE_MANGA_LIMIT_PER_MINUTE,
  LIKE_USER_LIMIT_PER_MINUTE,
  MemoryEngagementRateLimitStore
} from '../utils/engagement-rate-limit'
import { describe, expect, it } from 'vitest'

describe('engagement rate limit', () => {
  it('allows up to the per-user limit then rejects', async () => {
    const store = new MemoryEngagementRateLimitStore()
    for (let i = 0; i < LIKE_USER_LIMIT_PER_MINUTE; i++) {
      await expect(assertLikeWriteAllowed(store, 'user-1', `manga-${i}`)).resolves.toBeUndefined()
    }
    await expect(assertLikeWriteAllowed(store, 'user-1', 'manga-x')).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('allows up to the per-manga limit then rejects', async () => {
    const store = new MemoryEngagementRateLimitStore()
    for (let i = 0; i < LIKE_MANGA_LIMIT_PER_MINUTE; i++) {
      await expect(assertLikeWriteAllowed(store, `user-${i}`, 'manga-1')).resolves.toBeUndefined()
    }
    await expect(assertLikeWriteAllowed(store, 'user-extra', 'manga-1')).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('creates a memory store when CACHE is absent', () => {
    expect(createEngagementRateLimitStore()).toBeInstanceOf(MemoryEngagementRateLimitStore)
  })
})
