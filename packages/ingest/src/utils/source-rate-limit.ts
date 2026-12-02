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

export const SOURCE_WINDOW_MS = 60_000

/** Seconds until the current per-minute window rolls over. */
export function sourceWindowRetrySeconds(now = Date.now()): number {
  const remainingMs = SOURCE_WINDOW_MS - (now % SOURCE_WINDOW_MS)
  return Math.max(1, Math.ceil(remainingMs / 1000))
}

export async function listSourceCooldownSeconds(
  store: SourceRateLimitStore,
  sourceIds: Iterable<string>
): Promise<Map<string, number>> {
  const remaining = new Map<string, number>()
  for (const sourceId of sourceIds) {
    const remainingMs = await store.getCooldown(sourceId)
    if (remainingMs > 0) {
      remaining.set(sourceId, Math.max(1, Math.ceil(remainingMs / 1000)))
    }
  }
  return remaining
}

export async function listCooledDownSourceIds(
  store: SourceRateLimitStore,
  sourceIds: Iterable<string>
): Promise<Set<string>> {
  const remaining = await listSourceCooldownSeconds(store, sourceIds)
  return new Set(remaining.keys())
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
    const seconds = sourceWindowRetrySeconds()
    await store.setCooldown(sourceId, seconds)
    throw new QueueRetryAfterError(
      `Source ${sourceId} exceeded per-minute request window`,
      seconds
    )
  }
}

const MAX_QUEUE_DELAY_SECONDS = 43_200 // Cloudflare Queues 12-hour max delay

function parseRetryAfterSeconds(header: string | null): number | null {
  if (!header) return null
  const asInt = Number.parseInt(header, 10)
  if (Number.isFinite(asInt) && asInt > 0 && /^\s*\d+\s*$/.test(header)) {
    return asInt
  }
  const asDate = Date.parse(header)
  if (Number.isFinite(asDate)) {
    const diffSeconds = Math.ceil((asDate - Date.now()) / 1000)
    if (diffSeconds > 0) return diffSeconds
  }
  return null
}

export async function handleSourceRateLimitResponse(
  sourceId: string,
  store: SourceRateLimitStore | null,
  status: number,
  retryAfterHeader: string | null
): Promise<void> {
  if (status !== 429) {
    return
  }

  const parsedSeconds = parseRetryAfterSeconds(retryAfterHeader) ?? 120
  const seconds = Math.min(Math.max(parsedSeconds, 1), MAX_QUEUE_DELAY_SECONDS)

  if (store) {
    await store.setCooldown(sourceId, seconds)
  }
  throw new QueueRetryAfterError(`Source ${sourceId} returned HTTP 429`, seconds)
}
