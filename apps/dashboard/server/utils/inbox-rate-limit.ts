import { createError } from 'h3'

import type { CacheKvBinding } from './storage'

const KV_MIN_EXPIRATION_TTL_SECONDS = 60
const DAY_MS = 86_400_000

export const PROPOSAL_USER_LIMIT_PER_DAY = 8
export const REPORT_USER_LIMIT_PER_DAY = 8
export const REPORT_MANGA_LIMIT_PER_DAY = 20
export const APP_REPORT_USER_LIMIT_PER_DAY = 8

export type InboxRateLimitStore = {
  tryAcquireWindow: (key: string, limit: number) => Promise<boolean>
}

function dayBucket(): number {
  return Math.floor(Date.now() / DAY_MS)
}

function windowKey(scope: string, id: string): string {
  return `inbox:rl:${scope}:${id}:${dayBucket()}`
}

export class MemoryInboxRateLimitStore implements InboxRateLimitStore {
  private windows = new Map<string, number>()

  async tryAcquireWindow(key: string, limit: number): Promise<boolean> {
    const count = this.windows.get(key) ?? 0
    if (count >= limit) {
      return false
    }
    this.windows.set(key, count + 1)
    return true
  }
}

export class KvInboxRateLimitStore implements InboxRateLimitStore {
  constructor(private readonly kv: CacheKvBinding) {}

  async tryAcquireWindow(key: string, limit: number): Promise<boolean> {
    const raw = await this.kv.get(key, 'text')
    const count = typeof raw === 'string' ? Number.parseInt(raw, 10) || 0 : 0
    if (count >= limit) {
      return false
    }
    await this.kv.put(key, String(count + 1), {
      expirationTtl: Math.max(172800, KV_MIN_EXPIRATION_TTL_SECONDS)
    })
    return true
  }
}

export function createInboxRateLimitStore(kv?: CacheKvBinding): InboxRateLimitStore {
  if (kv) {
    return new KvInboxRateLimitStore(kv)
  }
  return new MemoryInboxRateLimitStore()
}

export async function assertProposalWriteAllowed(
  store: InboxRateLimitStore,
  userId: string
): Promise<void> {
  const allowed = await store.tryAcquireWindow(
    windowKey('proposal-user', userId),
    PROPOSAL_USER_LIMIT_PER_DAY
  )
  if (!allowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many proposals today — try again tomorrow'
    })
  }
}

export async function assertReportWriteAllowed(
  store: InboxRateLimitStore,
  userId: string,
  mangaId: string
): Promise<void> {
  const userAllowed = await store.tryAcquireWindow(
    windowKey('report-user', userId),
    REPORT_USER_LIMIT_PER_DAY
  )
  if (!userAllowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many reports today — try again tomorrow'
    })
  }

  const mangaAllowed = await store.tryAcquireWindow(
    windowKey('report-manga', mangaId),
    REPORT_MANGA_LIMIT_PER_DAY
  )
  if (!mangaAllowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many reports on this title today — retry later'
    })
  }
}

export async function assertAppReportWriteAllowed(
  store: InboxRateLimitStore,
  userId: string
): Promise<void> {
  const allowed = await store.tryAcquireWindow(
    windowKey('app-report-user', userId),
    APP_REPORT_USER_LIMIT_PER_DAY
  )
  if (!allowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many app reports today — try again tomorrow'
    })
  }
}
