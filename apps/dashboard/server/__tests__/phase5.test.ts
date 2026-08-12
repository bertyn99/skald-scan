import { describe, expect, it, vi } from 'vitest'

import redownloadHandler from '../api/manga/[mangaId]/chapters/[chapterId]/redownload.post'
import syncRangeHandler from '../api/manga/[mangaId]/sync-range.post'

import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
  createMockQueue,
  createMockR2,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ─── Mock getSource → mock provider with getMangaChapters ───

const mockSourceChapters = [
  { id: 'src-ch-1', title: 'Chapter 1', chapterNumber: 1, language: 'en', pagesCount: 10, isUnavailable: false, scanlatorId: null, volume: null, externalUrl: null },
  { id: 'src-ch-2', title: 'Chapter 2', chapterNumber: 2, language: 'en', pagesCount: 15, isUnavailable: false, scanlatorId: null, volume: null, externalUrl: null },
  { id: 'src-ch-3', title: 'Chapter 3', chapterNumber: 3, language: 'en', pagesCount: 20, isUnavailable: false, scanlatorId: null, volume: null, externalUrl: null }
]

const mockGetMangaChapters = vi.fn(async (_mangaId: string) => ({
  data: [...mockSourceChapters],
  total: mockSourceChapters.length
}))

const mockSource = {
  id: 'mangadex',
  name: 'MangaDex',
  getMangaChapters: mockGetMangaChapters
}

vi.mock('@skald-scan/sources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@skald-scan/sources')>()
  return {
    ...actual,
    BUILTIN_SOURCES: [],
    createDefaultRegistry: vi.fn(() => ({
      require: vi.fn((sourceId: string) => {
        if (sourceId === 'mangadex') return mockSource
        if (sourceId === 'comick') return { ...mockSource, id: 'comick', name: 'ComicK' }
        throw new Error(`Source "${sourceId}" not registered`)
      })
    }))
  }
})

// ─── POST /api/manga/:mangaId/chapters/:chapterId/redownload ───

describe('POST /api/manga/:mangaId/chapters/:chapterId/redownload', () => {
  it('purges existing pages, updates chapter, and enqueues download', async () => {
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } }, // manga exists
      { firstResult: { chapter_number: 1, status: 'available' } }, // chapter exists (FIX 1: now includes status)
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } }, // mangaSources lookup
      { allResult: { results: [] } }, // purgeChapterStorage: SELECT pages
      { runResult: { success: true } }, // purgeChapterStorage: DELETE pages
      { runResult: { success: true } } // UPDATE chapter
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue, SYNC_DOWNLOAD_QUEUE: downloadQueue },
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: { sourceId: 'mangadex' }
    })

    const result = await redownloadHandler(event)

    expect(result.queued).toBe(true)
    expect(result.jobId).toMatch(UUID_RE)
    expect(result.chapterId).toBe('ch-1')
    expect(result.sourceId).toBe('mangadex')
    expect(result.sourceChapterId).toBe('src-ch-1')
    expect(mockGetMangaChapters).toHaveBeenCalledWith('md-123')
    expect(downloadQueue._sent).toHaveLength(1)
    expect(downloadQueue._sent[0]).toMatchObject({
      type: 'download-pages',
      mangaId: 'manga-1',
      chapterId: 'ch-1',
      sourceId: 'mangadex',
      sourceChapterId: 'src-ch-1'
    })
    expect((downloadQueue._sent[0] as { jobId: string }).jobId).toBe(result.jobId)
    expect(queue._sent).toHaveLength(0)
  })

  it('returns 404 when manga not found', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'nonexistent', chapterId: 'ch-1' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(404)(() => redownloadHandler(event))
  })

  it('returns 404 when chapter not found', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: null }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', chapterId: 'nonexistent' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(404)(() => redownloadHandler(event))
  })

  it('returns 403 for non-admin', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(403)(() => redownloadHandler(event))
  })

  it('returns 401 for unauthenticated', async () => {
    const event = createAnonymousEvent({
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(401)(() => redownloadHandler(event))
  })

  it('returns 400 when sourceId is missing from body', async () => {
    const event = createAdminEvent({
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: {}
    })
    await expectThrowWithStatus(400)(() => redownloadHandler(event))
  })

  it('returns 400 when sourceId is not a full source', async () => {
    const event = createAdminEvent({
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: { sourceId: 'anilist' }
    })
    await expectThrowWithStatus(400)(() => redownloadHandler(event))
  })

  it('returns 404 when source is not linked to manga', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'ch-1', manga_id: 'manga-1', chapter_number: 1, status: 'available' } },
      { firstResult: null } // mangaSources not found
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(404)(() => redownloadHandler(event))
  })

  // ─── Regression: Fix 1 ───
  it('returns 404 when chapter does not belong to the requested manga (Fix 1)', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } }, // manga exists
      { firstResult: null } // chapter not found under this mangaId (prevents cross-manga access)
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', chapterId: 'ch-from-manga-b' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(404)(() => redownloadHandler(event))
  })

  // ─── Regression: Fix 4 ───
  it('returns 409 when chapter is already being processed (Fix 4)', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { chapter_number: 1, status: 'processing' } } // chapter is Processing
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', chapterId: 'ch-1' },
      body: { sourceId: 'mangadex' }
    })
    await expectThrowWithStatus(409)(() => redownloadHandler(event))
  })
})

// ─── POST /api/manga/:mangaId/sync-range ───

describe('POST /api/manga/:mangaId/sync-range', () => {
  it('creates new chapters and updates existing ones within the range', async () => {
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } }, // manga exists
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } }, // mangaSources
      // existing chapters in range (Available from same source → update)
      {
        allResult: {
          results: [{
            id: 'ch-1',
            chapter_number: 1,
            language: 'en',
            status: 'available',
            source_id: 'mangadex',
            pages_count: 10
          }]
        }
      },
      // Chapter 1: exists (updated)
      { allResult: { results: [] } }, // purge: SELECT pages
      { runResult: { success: true } }, // purge: DELETE pages
      { runResult: { success: true } }, // UPDATE ch 1
      // Chapter 2: doesn't exist (created)
      { runResult: { success: true, meta: { rows_written: 1 } } } // INSERT ch 2 (not skipped)
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue, SYNC_DOWNLOAD_QUEUE: downloadQueue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 2 }
    })

    const result = await syncRangeHandler(event)

    expect(result.queued).toBe(2)
    expect(result.chapters).toHaveLength(2)
    expect(result.chapters[0]).toMatchObject({
      chapterNumber: 1,
      sourceId: 'mangadex',
      action: 'updated'
    })
    expect(result.chapters[1]).toMatchObject({
      chapterNumber: 2,
      sourceId: 'mangadex',
      action: 'created'
    })
    expect(downloadQueue._sent).toHaveLength(2)
    expect(downloadQueue._sent[0]).toMatchObject({
      type: 'download-pages',
      mangaId: 'manga-1',
      sourceId: 'mangadex',
      sourceChapterId: 'src-ch-1'
    })
    expect(downloadQueue._sent[1]).toMatchObject({
      type: 'download-pages',
      mangaId: 'manga-1',
      sourceId: 'mangadex',
      sourceChapterId: 'src-ch-2'
    })
    expect(queue._sent).toHaveLength(0)
  })

  it('replaces stale processing chapters from another source and cancels their jobs', async () => {
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()
    const staleClaimedAt = Date.now() - (20 * 60 * 1000)
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'ck-123' } },
      {
        allResult: {
          results: [{
            id: 'ch-6',
            chapter_number: 6,
            language: 'en',
            status: 'processing',
            source_id: 'mangadex',
            pages_count: 0
          }]
        }
      },
      // countChapterPages
      { firstResult: { c: 0 } },
      // findProcessingJobsForChapter
      {
        allResult: {
          results: [{
            job_id: 'old-job-1',
            claimed_at: staleClaimedAt,
            metadata: JSON.stringify({
              type: 'download-pages',
              chapterId: 'ch-6',
              mangaId: 'manga-1',
              sourceId: 'mangadex'
            }),
            status: 'processing'
          }]
        }
      },
      // cancelQueueJob: select job — Object.values order must match select fields
      {
        firstResult: {
          status: 'processing',
          metadata: JSON.stringify({
            type: 'download-pages',
            chapterId: 'ch-6',
            mangaId: 'manga-1'
          })
        }
      },
      { firstResult: null }, // readJobMetadata before cancel
      { runResult: { success: true } }, // cancelQueueJob update
      { allResult: { results: [] } }, // purge pages select
      { runResult: { success: true } }, // purge delete
      { runResult: { success: true } } // update chapter
    ])

    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue, SYNC_DOWNLOAD_QUEUE: downloadQueue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'comick', fromChapter: 6, toChapter: 6 }
    })

    vi.mocked(mockGetMangaChapters).mockResolvedValueOnce({
      data: [{
        id: 'ck-ch-6',
        title: 'Chapter 6',
        chapterNumber: 6,
        language: 'en',
        pagesCount: 0,
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null
      }],
      total: 1
    })

    const result = await syncRangeHandler(event)

    expect(result.queued).toBe(1)
    expect(result.chapters[0]).toMatchObject({
      chapterNumber: 6,
      sourceId: 'comick',
      action: 'replaced',
      cancelledJobs: ['old-job-1']
    })
    expect(downloadQueue._sent).toHaveLength(1)
    expect(downloadQueue._sent[0]).toMatchObject({
      type: 'download-pages',
      sourceId: 'comick',
      sourceChapterId: 'ck-ch-6',
      chapterId: 'ch-6'
    })
  })

  it('queues only explicitly selected chapter numbers', async () => {
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } },
      { allResult: { results: [] } },
      { runResult: { success: true, meta: { rows_written: 1 } } },
      { runResult: { success: true, meta: { rows_written: 1 } } }
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue, SYNC_DOWNLOAD_QUEUE: downloadQueue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', chapterNumbers: [1, 3] }
    })

    const result = await syncRangeHandler(event)

    expect(result.queued).toBe(2)
    expect(result.chapters.map(c => c.chapterNumber).sort()).toEqual([1, 3])
    expect(downloadQueue._sent).toHaveLength(2)
    expect(queue._sent).toHaveLength(0)
  })

  it('queues only selected chapter ids (language-safe)', async () => {
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } },
      {
        allResult: {
          results: [{
            id: 'ch-fr-1',
            chapter_number: 1,
            language: 'fr',
            status: 'available',
            source_id: 'mangadex',
            pages_count: 10
          }]
        }
      },
      { allResult: { results: [] } }, // purge pages
      { runResult: { success: true } }, // purge delete
      { runResult: { success: true } } // update chapter
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue, SYNC_DOWNLOAD_QUEUE: downloadQueue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', chapterIds: ['ch-fr-1'] }
    })

    const result = await syncRangeHandler(event)

    expect(result.queued).toBe(1)
    expect(result.chapters[0]).toMatchObject({
      id: 'ch-fr-1',
      chapterNumber: 1,
      action: 'updated'
    })
    expect(downloadQueue._sent).toHaveLength(1)
    expect(downloadQueue._sent[0]).toMatchObject({
      chapterId: 'ch-fr-1',
      sourceChapterId: 'src-ch-1'
    })
  })

  it('skips chapters with isUnavailable true', async () => {
    const unavailableChapters = [
      { id: 'src-ch-1', title: 'Chapter 1', chapterNumber: 1, language: 'en', pagesCount: 10, isUnavailable: true, scanlatorId: null, volume: null, externalUrl: null }
    ]
    vi.mocked(mockGetMangaChapters).mockResolvedValueOnce({
      data: unavailableChapters,
      total: 1
    })

    const queue = createMockQueue()
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } },
      // FIX 3: pre-fetch (range is empty but query still runs)
      { allResult: { results: [] } }
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 1 }
    })

    const result = await syncRangeHandler(event)

    expect(result.queued).toBe(0)
    expect(result.chapters).toHaveLength(0)
    expect(result.skipped).toHaveLength(0)
    expect(queue._sent).toHaveLength(0)
  })

  it('returns 404 when manga not found', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'nonexistent' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 5 }
    })
    await expectThrowWithStatus(404)(() => syncRangeHandler(event))
  })

  it('returns 404 when source is not linked to manga', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: null }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 5 }
    })
    await expectThrowWithStatus(404)(() => syncRangeHandler(event))
  })

  it('returns 403 for non-admin', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 5 }
    })
    await expectThrowWithStatus(403)(() => syncRangeHandler(event))
  })

  it('returns 400 when fromChapter > toChapter', async () => {
    const event = createAdminEvent({
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 5, toChapter: 1 }
    })
    await expectThrowWithStatus(400)(() => syncRangeHandler(event))
  })

  it('returns 400 when sourceId is missing', async () => {
    const event = createAdminEvent({
      params: { mangaId: 'manga-1' },
      body: { fromChapter: 1, toChapter: 5 }
    })
    await expectThrowWithStatus(400)(() => syncRangeHandler(event))
  })

  it('returns 400 when fromChapter is not a number', async () => {
    const event = createAdminEvent({
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 'abc', toChapter: 5 }
    })
    await expectThrowWithStatus(400)(() => syncRangeHandler(event))
  })

  // ─── Regression: Fix 2 ───
  it('skips insert when source chapter is already linked to another chapter (Fix 2)', async () => {
    const queue = createMockQueue()
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } },
      // Pre-fetch: no existing chapters for this manga in range
      { allResult: { results: [] } },
      // INSERT conflicts with unique index chapters_source_chapter_uniq → DO NOTHING
      { runResult: { success: true, meta: { rows_written: 0 } } }
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 1 }
    })
    const result = await syncRangeHandler(event)
    expect(result.queued).toBe(0)
    expect(result.chapters).toHaveLength(0)
    expect(result.skipped).toHaveLength(1)
    expect(result.skipped[0]).toMatchObject({
      chapterNumber: 1,
      reason: 'Source chapter already linked to another chapter'
    })
  })

  // ─── Regression: Fix 3 ───
  it('returns 400 when range exceeds 50 chapters (Fix 3)', async () => {
    const fiftyPlusChapters = Array.from({ length: 51 }, (_, i) => ({
      id: `src-ch-${i + 1}`,
      title: `Chapter ${i + 1}`,
      chapterNumber: i + 1,
      language: 'en',
      pagesCount: 10,
      isUnavailable: false,
      scanlatorId: null,
      volume: null,
      externalUrl: null
    }))
    vi.mocked(mockGetMangaChapters).mockResolvedValueOnce({
      data: fiftyPlusChapters,
      total: 51
    })

    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 100 }
    })
    await expectThrowWithStatus(400)(() => syncRangeHandler(event))
  })

  // ─── Regression: Fix 5 ───
  it('continues processing other chapters when one chapter fails (Fix 5)', async () => {
    let sendCount = 0
    const downloadQueue = {
      send: async (_message: unknown): Promise<void> => {
        sendCount++
        if (sendCount === 1) throw new Error('Queue send failure')
      }
    }
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      { firstResult: { id: 'src-1', source_manga_id: 'md-123' } },
      // Pre-fetch: chapter 1 exists (same source)
      {
        allResult: {
          results: [{
            id: 'ch-1',
            chapter_number: 1,
            language: 'en',
            status: 'available',
            source_id: 'mangadex',
            pages_count: 10
          }]
        }
      },
      // Chapter 1: purge
      { allResult: { results: [] } },
      { runResult: { success: true } },
      // Chapter 1: update
      { runResult: { success: true } },
      // Chapter 1: dispatch fails → catch → revert to Unavailable
      { runResult: { success: true } },
      // Chapter 2: insert
      { runResult: { success: true, meta: { rows_written: 1 } } }
      // Chapter 2: dispatch succeeds
      // (no more D1 calls for dispatch, but queue send called)
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: createMockQueue(), SYNC_DOWNLOAD_QUEUE: downloadQueue },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'mangadex', fromChapter: 1, toChapter: 2 }
    })

    const result = await syncRangeHandler(event)

    expect(result.chapters).toHaveLength(2)
    // Chapter 1 should have error from failed dispatch
    expect(result.chapters[0]).toMatchObject({
      chapterNumber: 1,
      action: 'updated',
      error: expect.any(String)
    })
    // Chapter 2 should be successful
    expect(result.chapters[1]).toMatchObject({
      chapterNumber: 2,
      action: 'created'
    })
    expect(result.chapters[1].error).toBeUndefined()
  })
})
