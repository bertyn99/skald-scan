import { QueueRetryAfterError } from './queue-errors.ts'
import type { CacheKvBinding } from './storage.ts'

const KV_MIN_EXPIRATION_TTL_SECONDS = 60

type CooldownValue = {
  blockedUntil: number
}

export interface SourceRateLimitStore {
  getCooldown: (sourceId: string) => Promise<number>
  setCooldown: (sourceId: string, seconds: number) => Promise<void>
  tryAcquireWindow: (sourceId: string, limitPerMinute: number) => Promise<boolean>
}

function cooldownKey(sourceId: string): string {
  return `rl:cooldown:${sourceId}`
}

function windowKey(sourceId: string, minuteBucket: number): string {
  return `rl:window:${sourceId}:${minuteBucket}`
}

export class MemorySourceRateLimitStore implements SourceRateLimitStore {
  private cooldowns = new Map<string, number>()
  private windows = new Map<string, number>()

  async getCooldown(sourceId: string): Promise<number> {
    const blockedUntil = this.cooldowns.get(sourceId) ?? 0
    return Math.max(0, blockedUntil - Date.now())
  }

  async setCooldown(sourceId: string, seconds: number): Promise<void> {
    this.cooldowns.set(sourceId, Date.now() + seconds * 1000)
  }

  async tryAcquireWindow(sourceId: string, limitPerMinute: number): Promise<boolean> {
    const bucket = Math.floor(Date.now() / 60_000)
    const key = windowKey(sourceId, bucket)
    const count = this.windows.get(key) ?? 0
    if (count >= limitPerMinute) {
      return false
    }
    this.windows.set(key, count + 1)
    return true
  }
}

export class KvSourceRateLimitStore implements SourceRateLimitStore {
  constructor(private readonly kv: CacheKvBinding) {}

  async getCooldown(sourceId: string): Promise<number> {
    const raw = await this.kv.get(cooldownKey(sourceId), 'text')
    if (!raw || typeof raw !== 'string') {
      return 0
    }
    try {
      const value = JSON.parse(raw) as CooldownValue
      return Math.max(0, value.blockedUntil - Date.now())
    } catch {
      return 0
    }
  }

  async setCooldown(sourceId: string, seconds: number): Promise<void> {
    const ttlSeconds = Math.max(seconds, KV_MIN_EXPIRATION_TTL_SECONDS)
    const value: CooldownValue = {
      blockedUntil: Date.now() + seconds * 1000
    }
    await this.kv.put(cooldownKey(sourceId), JSON.stringify(value), {
      expirationTtl: ttlSeconds
    })
  }

  // NOTE: read-modify-write is not atomic on KV. Concurrent workers may read the
  // same count and all acquire the window. This is acceptable for source rate
  // limiting — if the source returns 429, setCooldown() provides a hard block.
  // A truly atomic counter would require Durable Objects, which is overkill here.
  async tryAcquireWindow(sourceId: string, limitPerMinute: number): Promise<boolean> {
    const bucket = Math.floor(Date.now() / 60_000)
    const key = windowKey(sourceId, bucket)
    const raw = await this.kv.get(key, 'text')
    const count = typeof raw === 'string' ? Number.parseInt(raw, 10) : 0
    if (!Number.isFinite(count) || count >= limitPerMinute) {
      return false
    }
    await this.kv.put(key, String(count + 1), { expirationTtl: 120 })
    return true
  }
}

export function createSourceRateLimitStore(
  cache?: CacheKvBinding
): SourceRateLimitStore | null {
  if (!cache) {
    return null
  }
  return new KvSourceRateLimitStore(cache)
}

export async function assertSourceRequestAllowed(
  sourceId: string,
  store: SourceRateLimitStore | null,
  limitPerMinute = 60
): Promise<void> {
  if (!store) {
    return
  }

  const cooldownMs = await store.getCooldown(sourceId)
  if (cooldownMs > 0) {
    throw new QueueRetryAfterError(
      `Source ${sourceId} is in cooldown`,
      Math.max(1, Math.ceil(cooldownMs / 1000))
    )
  }

  const acquired = await store.tryAcquireWindow(sourceId, limitPerMinute)
  if (!acquired) {
    throw new QueueRetryAfterError(
      `Source ${sourceId} exceeded per-minute request window`,
      60
    )
  }
}

export async function handleSourceRateLimitResponse(
  sourceId: string,
  store: SourceRateLimitStore | null,
  status: number,
  retryAfterHeader: string | null
): Promise<void> {
  if (status !== 429 || !store) {
    return
  }

  const parsedRetryAfter = retryAfterHeader
    ? Number.parseInt(retryAfterHeader, 10)
    : Number.NaN
  const seconds = Number.isFinite(parsedRetryAfter) && parsedRetryAfter > 0
    ? parsedRetryAfter
    : 120

  await store.setCooldown(sourceId, seconds)
  throw new QueueRetryAfterError(`Source ${sourceId} returned HTTP 429`, Math.max(seconds, 1))
}
