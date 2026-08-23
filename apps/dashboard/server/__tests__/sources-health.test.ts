import { beforeEach, describe, expect, it, vi } from 'vitest'

import sourcesHealthHandler from '../api/admin/sources/health.get'
import { createAdminEvent, createReaderEvent, expectThrowWithStatus } from './fixtures'

const {
  mockSelect,
  mockFrom,
  mockInnerJoin,
  mockWhere,
  mockLimit,
  mockAll
} = vi.hoisted(() => {
  const all = vi.fn()
  const limit = vi.fn(() => ({ all }))
  const where = vi.fn(() => ({ limit }))
  const innerJoin = vi.fn(() => ({ where }))
  const from = vi.fn(() => ({ innerJoin }))
  const select = vi.fn(() => ({ from }))
  return {
    mockSelect: select,
    mockFrom: from,
    mockInnerJoin: innerJoin,
    mockWhere: where,
    mockLimit: limit,
    mockAll: all
  }
})

vi.mock('drizzle-orm/d1', () => ({
  drizzle: () => ({
    select: mockSelect
  })
}))

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>()
  return {
    ...actual,
    eq: vi.fn((_col, _val) => 'eq'),
    isNull: vi.fn(_col => 'isNull')
  }
})

vi.mock('@skald-scan/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@skald-scan/shared')>()
  return {
    ...actual
  }
})

describe('GET /api/admin/sources/health', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFrom.mockReturnValue({ innerJoin: mockInnerJoin })
    mockInnerJoin.mockReturnValue({ where: mockWhere })
    mockWhere.mockReturnValue({ limit: mockLimit })
    mockLimit.mockReturnValue({ all: mockAll })
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({})
    await expectThrowWithStatus(403)(() => sourcesHealthHandler(event))
  })

  it('excludes soft-deleted manga via join and counts only live rows', async () => {
    mockAll.mockResolvedValue([
      {
        sourceId: 'comick',
        syncPriority: 0,
        autoSyncEnabled: true,
        syncStatus: 'idle',
        lastError: null,
        lastSyncedAt: new Date('2026-07-24T15:07:00Z')
      },
      {
        sourceId: 'comick',
        syncPriority: null,
        autoSyncEnabled: true,
        syncStatus: 'idle',
        lastError: null,
        lastSyncedAt: null
      }
    ])

    const event = createAdminEvent({ env: { DB: {} as never } })
    const result = await sourcesHealthHandler(event)

    expect(mockInnerJoin).toHaveBeenCalled()
    expect(mockWhere).toHaveBeenCalled()

    const comick = result.sources.find(s => s.sourceId === 'comick')
    const mangareader = result.sources.find(s => s.sourceId === 'mangareader')

    expect(comick).toMatchObject({
      kind: 'content',
      defaultLanguages: ['en', 'fr', 'es', 'pt'],
      identityTrusted: false,
      circuit: {
        failureCount: 0,
        threshold: 3,
        cooldownMs: 60_000,
        isOpen: false,
        blockedUntil: null,
        retryAfterMs: null
      },
      totalManga: 2,
      primaryCount: 1,
      autoSyncCount: 2
    })
    expect(mangareader?.totalManga).toBe(0)

    const anilist = result.sources.find(s => s.sourceId === 'anilist')
    expect(anilist).toMatchObject({
      kind: 'metadata',
      defaultLanguages: ['en']
    })

    const mangadex = result.sources.find(s => s.sourceId === 'mangadex')
    expect(mangadex?.identityTrusted).toBe(true)

    expect(result.contentSourceCount).toBe(12)
    expect(result.metadataSourceCount).toBe(1)
  })

  it('returns zero counts when no live manga_sources rows exist', async () => {
    mockAll.mockResolvedValue([])

    const event = createAdminEvent({ env: { DB: {} as never } })
    const result = await sourcesHealthHandler(event)

    expect(result.sources.every(s => s.totalManga === 0)).toBe(true)
    expect(result.totalErrors).toBe(0)
  })
})
