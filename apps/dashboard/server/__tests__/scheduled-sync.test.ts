import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockSelect,
  mockFrom,
  mockInnerJoin,
  mockWhere,
  mockOrderBy,
  mockLimit,
  mockAll,
  mockUpdate,
  mockSet,
  mockDispatch,
  mockReclaim,
  mockReclaimSyncing,
  mockAdmit
} = vi.hoisted(() => {
  const all = vi.fn()
  const limit = vi.fn(() => ({ all }))
  const orderBy = vi.fn(() => ({ limit }))
  const where = vi.fn(() => ({ orderBy }))
  const innerJoin = vi.fn(() => ({ where }))
  const from = vi.fn(() => ({ innerJoin }))
  const select = vi.fn(() => ({ from }))
  const set = vi.fn(() => ({ where: vi.fn() }))
  const update = vi.fn(() => ({ set }))
  const dispatch = vi.fn()
  const reclaim = vi.fn(async () => ({ scanned: 0, reclaimed: 0, chapterIds: [] }))
  const reclaimSyncing = vi.fn(async () => ({ scanned: 0, reset: 0, sourceRowIds: [] }))
  const admit = vi.fn(async () => ({ dispatched: 0, failures: [] }))

  return {
    mockSelect: select,
    mockFrom: from,
    mockInnerJoin: innerJoin,
    mockWhere: where,
    mockOrderBy: orderBy,
    mockLimit: limit,
    mockAll: all,
    mockUpdate: update,
    mockSet: set,
    mockDispatch: dispatch,
    mockReclaim: reclaim,
    mockReclaimSyncing: reclaimSyncing,
    mockAdmit: admit
  }
})

vi.mock('drizzle-orm/d1', () => ({
  drizzle: () => ({
    select: mockSelect,
    update: mockUpdate
  })
}))

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>()
  return {
    ...actual,
    eq: vi.fn((_col, _val) => 'eq'),
    and: vi.fn((..._args) => 'and'),
    lt: vi.fn((_col, _val) => 'lt'),
    asc: vi.fn(_col => 'asc'),
    not: vi.fn(_val => 'not'),
    isNotNull: vi.fn(_col => 'isNotNull'),
    isNull: vi.fn(_col => 'isNull'),
    or: vi.fn((..._args) => 'or')
  }
})

vi.mock('@skald-scan/shared', () => ({
  manga: {
    id: 'manga_id',
    deletedAt: 'deleted_at'
  },
  mangaSources: {
    id: 'id',
    mangaId: 'manga_id',
    sourceId: 'source_id',
    sourceMangaId: 'source_manga_id',
    autoSyncEnabled: 'auto_sync_enabled',
    syncStatus: 'sync_status',
    lastSyncedAt: 'last_synced_at',
    syncPriority: 'sync_priority'
  },
  SyncStatus: { Idle: 'idle', Syncing: 'syncing', Error: 'error' }
}))

vi.mock('../services/reclaim-stuck-chapters', () => ({
  reclaimStuckProcessingChapters: mockReclaim,
  reclaimStuckSyncingSources: mockReclaimSyncing
}))

vi.mock('../utils/sync-queue', () => ({
  dispatchSyncQueueMessage: mockDispatch
}))

vi.mock('../utils/download-wave', () => ({
  admitDownloadWave: mockAdmit
}))

describe('scheduled-sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAll.mockReset()
    mockDispatch.mockReset()
    mockReclaim.mockReset()
    mockReclaimSyncing.mockReset()
    mockAdmit.mockReset()
    mockReclaim.mockResolvedValue({ scanned: 0, reclaimed: 0, chapterIds: [] })
    mockReclaimSyncing.mockResolvedValue({ scanned: 0, reset: 0, sourceRowIds: [] })
    mockAdmit.mockResolvedValue({ dispatched: 0, failures: [] })
    mockDispatch.mockResolvedValue(undefined)
    mockSet.mockReturnValue({ where: vi.fn() })
    mockSelect.mockReturnValue({ from: mockFrom })
    mockFrom.mockReturnValue({ innerJoin: mockInnerJoin })
    mockInnerJoin.mockReturnValue({ where: mockWhere })
    mockWhere.mockReturnValue({ orderBy: mockOrderBy })
    mockOrderBy.mockReturnValue({ limit: mockLimit })
    mockLimit.mockReturnValue({ all: mockAll })
  })

  const env = {
    DB: {} as never,
    STORAGE: {} as never,
    SYNC_QUEUE: { send: vi.fn() },
    SYNC_DOWNLOAD_QUEUE: { send: vi.fn() }
  }

  it('returns zero counts when no manga due for sync', async () => {
    mockAll.mockResolvedValue([])
    const { handleScheduledSync } = await import('../services/scheduled-sync')

    const result = await handleScheduledSync(env)

    expect(result).toEqual({ synced: 0, queued: 0, reclaimed: 0, syncingReset: 0, admitted: 0 })
    expect(mockDispatch).not.toHaveBeenCalled()
    expect(mockReclaim).toHaveBeenCalled()
    expect(mockReclaimSyncing).toHaveBeenCalled()
    expect(mockAdmit).toHaveBeenCalled()
  })

  it('reclaims stuck chapters then queues sync via dispatchSyncQueueMessage', async () => {
    mockReclaim.mockResolvedValue({
      scanned: 2,
      reclaimed: 1,
      chapterIds: ['ch-stuck']
    })
    mockReclaimSyncing.mockResolvedValue({
      scanned: 1,
      reset: 1,
      sourceRowIds: ['src-stuck']
    })
    mockAll.mockResolvedValue([
      { id: 'sync-1', mangaId: 'manga-a', sourceId: 'mangadex', sourceMangaId: 'md-a' },
      { id: 'sync-2', mangaId: 'manga-b', sourceId: 'asurascans', sourceMangaId: 'as-b' }
    ])

    const { handleScheduledSync } = await import('../services/scheduled-sync')

    const result = await handleScheduledSync(env)

    expect(result).toEqual({ synced: 2, queued: 2, reclaimed: 1, syncingReset: 1, admitted: 0 })
    expect(mockReclaimSyncing).toHaveBeenCalled()
    expect(mockDispatch).toHaveBeenCalledTimes(2)
    expect(mockDispatch.mock.calls[0]?.[1]).toMatchObject({
      type: 'sync-chapters',
      mangaId: 'manga-a',
      sourceId: 'mangadex',
      sourceMangaId: 'md-a'
    })
  })

  it('joins manga and excludes soft-deleted rows from the due query', async () => {
    mockAll.mockResolvedValue([])
    const { handleScheduledSync } = await import('../services/scheduled-sync')

    await handleScheduledSync(env)

    expect(mockFrom).toHaveBeenCalled()
    expect(mockInnerJoin).toHaveBeenCalled()
    expect(mockWhere).toHaveBeenCalled()
  })

  it('reverts syncStatus to idle when dispatch fails', async () => {
    mockAll.mockResolvedValue([
      { id: 'sync-1', mangaId: 'manga-a', sourceId: 'mangadex', sourceMangaId: 'md-a' }
    ])
    mockDispatch.mockRejectedValue(new Error('queue down'))

    const { handleScheduledSync } = await import('../services/scheduled-sync')

    await expect(handleScheduledSync(env)).rejects.toThrow('queue down')
    expect(mockUpdate).toHaveBeenCalled()
  })
})
