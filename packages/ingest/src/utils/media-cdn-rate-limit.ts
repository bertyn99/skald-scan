import type { CacheKvBinding } from './storage.ts'

const KV_MIN_EXPIRATION_TTL_SECONDS = 60

/** Max on-demand jSquash transforms per client IP per minute (cache misses only). */
export const MEDIA_TRANSFORM_LIMIT_PER_MINUTE = 120

type MediaTransformRateLimitStore = {
  tryAcquireWindow: (clientKey: string, limitPerMinute: number) => Promise<boolean>
}

function windowKey(clientKey: string, minuteBucket: number): string {
  return `media-cdn:rl:${clientKey}:${minuteBucket}`
}

export class MemoryMediaTransformRateLimitStore implements MediaTransformRateLimitStore {
  private windows = new Map<string, number>()

  async tryAcquireWindow(clientKey: string, limitPerMinute: number): Promise<boolean> {
    const bucket = Math.floor(Date.now() / 60_000)
    const key = windowKey(clientKey, bucket)
    const count = this.windows.get(key) ?? 0
    if (count >= limitPerMinute) {
      return false
    }
    this.windows.set(key, count + 1)
    return true
  }
}

export class KvMediaTransformRateLimitStore implements MediaTransformRateLimitStore {
  constructor(private readonly kv: CacheKvBinding) {}

  // Same non-atomic KV caveat as source rate limits — acceptable for soft CPU guardrails.
  async tryAcquireWindow(clientKey: string, limitPerMinute: number): Promise<boolean> {
    const bucket = Math.floor(Date.now() / 60_000)
    const key = windowKey(clientKey, bucket)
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

export function createMediaTransformRateLimitStore(
  kv?: CacheKvBinding
): MediaTransformRateLimitStore {
  if (kv) {
    return new KvMediaTransformRateLimitStore(kv)
  }
  return new MemoryMediaTransformRateLimitStore()
}

export async function assertMediaTransformAllowed(
  store: MediaTransformRateLimitStore,
  clientKey: string,
  limitPerMinute = MEDIA_TRANSFORM_LIMIT_PER_MINUTE
): Promise<void> {
  const allowed = await store.tryAcquireWindow(clientKey || 'anonymous', limitPerMinute)
  if (!allowed) {
    const error = new Error('Media transform rate limit exceeded') as Error & {
      statusCode: number
      statusMessage: string
    }
    error.statusCode = 429
    error.statusMessage = 'Too many image transforms — retry shortly'
    throw error
  }
}
