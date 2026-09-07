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
  mockFindJobs,
  mockCancel,
  mockPurge
} = vi.hoisted(() => {
  const all = vi.fn()
  const limit = vi.fn(() => ({ all }))
  const orderBy = vi.fn(() => ({ limit }))
  const where = vi.fn(() => ({ orderBy }))
  const innerJoin = vi.fn(() => ({ where }))
  const from = vi.fn(() => ({ innerJoin }))
  const select = vi.fn(() => ({ from }))
  const setWhere = vi.fn()
  const set = vi.fn(() => ({ where: setWhere }))
  const update = vi.fn(() => ({ set }))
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
    mockFindJobs: vi.fn(),
    mockCancel: vi.fn(),
    mockPurge: vi.fn()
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
    inArray: vi.fn((_col, _val) => 'inArray'),
    isNull: vi.fn(_col => 'isNull'),
    or: vi.fn((..._args) => 'or')
  }
})

vi.mock('@skald-scan/shared', () => ({
  ChapterStatus: {
    Available: 'available',
    Pending: 'pending',
    Processing: 'processing',
    Unavailable: 'unavailable'
  },
  ProcessedJobStatus: {
    Processing: 'processing',
    Completed: 'completed',
    Completed: 'completed',
    Failed: 'failed',
    Cancelled: 'cancelled'
  },
  SyncStatus: {
    Idle: 'idle',
    Syncing: 'syncing',
    Error: 'error'
  },
  chapters: {
    id: 'id',
    mangaId: 'manga_id',
    status: 'status',
    updatedAt: 'updated_at'
  },
  manga: {
    id: 'manga_id',
    deletedAt: 'deleted_at'
  },
  mangaSources: {
    id: 'id',
    mangaId: 'manga_id',
    syncStatus: 'sync_status',
    updatedAt: 'updated_at',
    lastError: 'last_error'
  }
}))

vi.mock('../utils/queue-jobs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/queue-jobs')>()
  return {
    ...actual,
    findJobsForChapter: mockFindJobs,
    cancelQueueJob: mockCancel,
    isJobClaimStale: actual.isJobClaimStale,
    STUCK_JOB_CUTOFF_MS: actual.STUCK_JOB_CUTOFF_MS
  }
})

vi.mock('../utils/chapter-operations', () => ({
  purgeChapterStorage: mockPurge
}))

describe('reclaimStuckProcessingChapters', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFrom.mockReturnValue({ innerJoin: mockInnerJoin })
    mockInnerJoin.mockReturnValue({ where: mockWhere })
    mockWhere.mockReturnValue({ orderBy: mockOrderBy })
    mockOrderBy.mockReturnValue({ limit: mockLimit })
    mockLimit.mockReturnValue({ all: mockAll })
    mockSet.mockReturnValue({ where: vi.fn() })
    mockFindJobs.mockResolvedValue([])
    mockCancel.mockResolvedValue({ ok: true, metadata: {} })
    mockPurge.mockResolvedValue(undefined)
  })

  it('returns zeros when no stuck candidates', async () => {
    mockAll.mockResolvedValue([])
    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result).toEqual({ scanned: 0, reclaimed: 0, chapterIds: [] })
    expect(mockPurge).not.toHaveBeenCalled()
  })

  it('skips chapters that still have a fresh processing job', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-1',
      updatedAt: new Date(Date.now() - 20 * 60 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-1',
        claimedAt: Date.now(),
        type: 'download-pages',
        status: 'processing'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(0)
    expect(mockPurge).not.toHaveBeenCalled()
  })

  it('skips chapters with no job row inside queue-pending grace', async () => {
    // Candidate query already requires updatedAt < 15m, but grace is 30m.
    // A chapter at 20m old with no processed_jobs may still have a queued message.
    mockAll.mockResolvedValue([{
      id: 'ch-queued',
      updatedAt: new Date(Date.now() - 20 * 60 * 1000)
    }])
    mockFindJobs.mockResolvedValue([])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(0)
    expect(mockPurge).not.toHaveBeenCalled()
  })

  it('reclaims chapters with stale processing jobs', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-stuck',
      updatedAt: new Date(Date.now() - 20 * 60 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-stale',
        claimedAt: Date.now() - 20 * 60 * 1000,
        type: 'download-pages',
        status: 'processing'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result).toEqual({
      scanned: 1,
      reclaimed: 1,
      chapterIds: ['ch-stuck']
    })
    expect(mockCancel).toHaveBeenCalledWith(
      expect.anything(),
      'job-stale',
      expect.any(String)
    )
    expect(mockUpdate).toHaveBeenCalled()
    expect(mockPurge).toHaveBeenCalledWith(
      expect.anything(),
      ['ch-stuck']
    )
  })

  it('reclaims chapters with failed jobs and no fresh processing job', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-failed',
      updatedAt: new Date(Date.now() - 20 * 60 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-failed',
        claimedAt: Date.now() - 5 * 60 * 1000,
        type: 'download-pages',
        status: 'failed'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(1)
    expect(mockCancel).not.toHaveBeenCalled()
    expect(mockPurge).toHaveBeenCalled()
  })

  it('does not reclaim a freshly admitted chapter that still has an older failed Job', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-retry-admit',
      updatedAt: new Date(Date.now() - 20 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-old-fail',
        claimedAt: Date.now() - 2 * 60 * 1000,
        type: 'download-pages',
        status: 'failed'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(0)
    expect(mockPurge).not.toHaveBeenCalled()
  })

  it('reclaims a Processing chapter as soon as its Job is failed, without the 15m cutoff', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-just-failed',
      updatedAt: new Date(Date.now() - 20 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-dead',
        claimedAt: Date.now() - 15 * 1000,
        type: 'download-pages',
        status: 'failed'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(1)
    expect(result.chapterIds).toEqual(['ch-just-failed'])
    expect(mockPurge).toHaveBeenCalledWith(expect.anything(), ['ch-just-failed'])
  })

  it('does not reclaim a chapter whose failed Job is waiting on rate-limit retry-after', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-429',
      updatedAt: new Date(Date.now() - 20 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-429',
        claimedAt: Date.now() - 15 * 1000,
        processedAt: Date.now() - 5 * 1000,
        type: 'download-pages',
        status: 'failed',
        retryReason: 'rate-limited',
        retryAfterSeconds: 60
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(0)
    expect(mockPurge).not.toHaveBeenCalled()
  })

  it('reclaims no-job orphans after extended queue-pending grace', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-orphan',
      updatedAt: new Date(Date.now() - 35 * 60 * 1000)
    }])
    mockFindJobs.mockResolvedValue([])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(1)
    expect(mockPurge).toHaveBeenCalledWith(expect.anything(), ['ch-orphan'])
  })

  it('does not reclaim a freshly admitted chapter that still has an older completed Job', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-readmit',
      updatedAt: new Date(Date.now() - 20 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-old-ok',
        claimedAt: Date.now() - 2 * 60 * 60 * 1000,
        type: 'download-pages',
        status: 'completed'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(0)
    expect(mockPurge).not.toHaveBeenCalled()
  })

  it('reclaims Processing chapters whose only jobs are completed after queue-pending grace', async () => {
    mockAll.mockResolvedValue([{
      id: 'ch-done',
      updatedAt: new Date(Date.now() - 35 * 60 * 1000)
    }])
    mockFindJobs.mockResolvedValue([
      {
        jobId: 'job-done',
        claimedAt: Date.now() - 40 * 60 * 1000,
        type: 'download-pages',
        status: 'completed'
      }
    ])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(1)
    expect(mockCancel).not.toHaveBeenCalled()
    expect(mockFindJobs).toHaveBeenCalledWith(
      expect.anything(),
      'ch-done',
      expect.arrayContaining(['completed', 'failed', 'cancelled'])
    )
  })

  it('reclaims more than one batch of leaked Processing chapters', async () => {
    const firstBatch = Array.from({ length: 50 }, (_, i) => ({
      id: `ch-${i}`,
      updatedAt: new Date(Date.now() - 40 * 60 * 1000)
    }))
    mockAll
      .mockResolvedValueOnce(firstBatch)
      .mockResolvedValueOnce([{
        id: 'ch-last',
        updatedAt: new Date(Date.now() - 40 * 60 * 1000)
      }])
    mockFindJobs.mockResolvedValue([])

    const { reclaimStuckProcessingChapters } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckProcessingChapters({
      DB: {} as never,
      STORAGE: {} as never
    })

    expect(result.reclaimed).toBe(51)
    expect(result.chapterIds).toContain('ch-last')
    expect(mockPurge).toHaveBeenCalledTimes(2)
  })
})

describe('reclaimStuckSyncingSources', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFrom.mockReturnValue({ innerJoin: mockInnerJoin })
    mockInnerJoin.mockReturnValue({ where: mockWhere })
    mockWhere.mockReturnValue({ limit: mockLimit })
    mockLimit.mockReturnValue({ all: mockAll })
    mockSet.mockReturnValue({ where: vi.fn() })
  })

  it('resets Syncing sources older than cutoff to Idle', async () => {
    mockAll.mockResolvedValue([{ id: 'src-1' }, { id: 'src-2' }])
    const { reclaimStuckSyncingSources } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckSyncingSources({ DB: {} as never })

    expect(result).toEqual({
      scanned: 2,
      reset: 2,
      sourceRowIds: ['src-1', 'src-2']
    })
    expect(mockUpdate).toHaveBeenCalled()
    expect(mockSet).toHaveBeenCalledWith({
      syncStatus: 'idle',
      lastError: 'Reset stuck Syncing status'
    })
  })

  it('returns zeros when no stuck Syncing sources', async () => {
    mockAll.mockResolvedValue([])
    const { reclaimStuckSyncingSources } = await import('../services/reclaim-stuck-chapters')

    const result = await reclaimStuckSyncingSources({ DB: {} as never })

    expect(result).toEqual({ scanned: 0, reset: 0, sourceRowIds: [] })
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})
