import { createError } from 'h3'

import type { CacheKvBinding } from './storage'

const KV_MIN_EXPIRATION_TTL_SECONDS = 60

/** Max like/unlike writes per authenticated user per minute. */
export const LIKE_USER_LIMIT_PER_MINUTE = 60

/** Max like/unlike writes targeting a single manga per minute (all users). */
export const LIKE_MANGA_LIMIT_PER_MINUTE = 10

export type EngagementRateLimitStore = {
  tryAcquireWindow: (key: string, limitPerMinute: number) => Promise<boolean>
}

function windowKey(scope: string, id: string, minuteBucket: number): string {
  return `engagement:rl:${scope}:${id}:${minuteBucket}`
}

export class MemoryEngagementRateLimitStore implements EngagementRateLimitStore {
  private windows = new Map<string, number>()

  async tryAcquireWindow(key: string, limitPerMinute: number): Promise<boolean> {
    const count = this.windows.get(key) ?? 0
    if (count >= limitPerMinute) {
      return false
    }
    this.windows.set(key, count + 1)
    return true
  }
}

export class KvEngagementRateLimitStore implements EngagementRateLimitStore {
  constructor(private readonly kv: CacheKvBinding) {}

  // Same non-atomic KV caveat as media/source rate limits — soft guardrail only.
  async tryAcquireWindow(key: string, limitPerMinute: number): Promise<boolean> {
    const raw = await this.kv.get(key, 'text')
    const count = typeof raw === 'string' ? Number.parseInt(raw, 10) || 0 : 0
    if (count >= limitPerMinute) {
      return false
    }
    await this.kv.put(key, String(count + 1), {
      expirationTtl: Math.max(120, KV_MIN_EXPIRATION_TTL_SECONDS)
    })
    return true
  }
}

export function createEngagementRateLimitStore(
  kv?: CacheKvBinding
): EngagementRateLimitStore {
  if (kv) {
    return new KvEngagementRateLimitStore(kv)
  }
  return new MemoryEngagementRateLimitStore()
}

function minuteKey(scope: string, id: string): string {
  const bucket = Math.floor(Date.now() / 60_000)
  return windowKey(scope, id, bucket)
}

export async function assertLikeWriteAllowed(
  store: EngagementRateLimitStore,
  userId: string,
  mangaId: string
): Promise<void> {
  const userAllowed = await store.tryAcquireWindow(
    minuteKey('user', userId),
    LIKE_USER_LIMIT_PER_MINUTE
  )
  if (!userAllowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many like actions — retry shortly'
    })
  }

  const mangaAllowed = await store.tryAcquireWindow(
    minuteKey('manga', mangaId),
    LIKE_MANGA_LIMIT_PER_MINUTE
  )
  if (!mangaAllowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many likes on this title — retry shortly'
    })
  }
}
