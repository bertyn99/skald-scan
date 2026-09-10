import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ChapterStatus } from '@skald-scan/shared'

import { handleDownloadPages } from '../services/download-pages'
import { handleExtractZip } from '../services/extract-zip'
import { handleSyncChapters } from '../services/sync-chapters'

import { createMockD1, createMockQueue, createMockR2 } from './fixtures'

// ─── fflate mock (hoisted before service import) ────────
const mockUnzipSync = vi.hoisted(() => vi.fn())
vi.mock('fflate', () => ({
  unzipSync: mockUnzipSync
}))

// ─── source mock (hoisted) ────────────────────────────

const { mockGetChapterPages, mockGetMangaChapters, mockTrySlotFailover } = vi.hoisted(() => ({
  mockGetChapterPages: vi.fn(),
  mockGetMangaChapters: vi.fn(),
  mockTrySlotFailover: vi.fn()
}))

vi.mock('../utils/sources', () => ({
  getSources: vi.fn(() => ({
    describe: () => ({
      id: 'mangadex',
      name: 'MangaDex',
      kind: 'content',
      defaultLanguages: ['en', 'fr', 'es', 'pt']
    }),
    listing: ({ listingId }: { listingId: string }) => ({
      chapters: (opts?: unknown) => mockGetMangaChapters(listingId, opts)
    }),
    pages: mockGetChapterPages
  })),
  isContentSource: (sourceId: string) => sourceId !== 'anilist'
}))

vi.mock('../utils/slot-failover', () => ({
  trySlotFailover: (...args: unknown[]) => mockTrySlotFailover(...args)
}))

const mockTransformImageWidth = vi.hoisted(() =>
  vi.fn(async () => new Uint8Array([9, 9, 9]).buffer)
)

const mockSharp = vi.hoisted(() => {
  const pipeline = {
    webp: vi.fn(() => pipeline),
    toBuffer: vi.fn(async () => new Uint8Array([7, 7, 7, 7]).buffer)
  }
  return vi.fn(() => pipeline)
})

const mockFetchSourcePageImage = vi.hoisted(() =>
  vi.fn(async (url: string) => ({
    buffer: new Uint8Array([1, 2, 3]).buffer,
    contentType: url.endsWith('.png') ? 'image/png' : 'image/webp'
  }))
)

vi.mock('../utils/image-sharp', () => ({
  sharp: mockSharp,
  transformImageWidth: mockTransformImageWidth,
  sniffImageContentType: vi.fn(),
  ImageDecodeLimitError: class ImageDecodeLimitError extends Error {},
  isImageCodecFallbackError: () => false
}))

vi.mock('../utils/cover', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/cover')>()
  return {
    ...actual,
    fetchSourcePageImage: mockFetchSourcePageImage
  }
})

// ─── helpers ─────────────────────────────────────────────

function createMockR2Object(bytes: number[]): {
  body: ReadableStream<Uint8Array>
  httpEtag: string
  httpMetadata: { contentType?: string }
  arrayBuffer: () => Promise<ArrayBuffer>
  text: () => Promise<string>
} {
  const data = new Uint8Array(bytes)
  const buffer: ArrayBuffer = new ArrayBuffer(bytes.length)
  new Uint8Array(buffer).set(data)
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(data)
        controller.close()
      }
    }),
    httpEtag: 'etag-test',
    httpMetadata: {},
    arrayBuffer: () => Promise.resolve(buffer),
    text: () => Promise.resolve('')
  }
}

// ─── extract-zip service ─────────────────────────────────

describe('handleExtractZip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUnzipSync.mockReset()
    mockUnzipSync.mockReturnValue({})
  })

  it('skips already-processed job', async () => {
    const db = createMockD1([
      // atomic claim returns null → already claimed
      { firstResult: null }
    ])
    const storage = createMockR2()

    await handleExtractZip(
      { type: 'extract-zip', jobId: 'job-done', mangaId: 'm-1', chapterId: 'c-1', tempR2Key: 'temp/job-done.zip' },
      { DB: db, STORAGE: storage }
    )

    expect(storage.get).not.toHaveBeenCalled()
    expect(storage.put).not.toHaveBeenCalled()
  })

  it('extracts images from ZIP and stores to R2', async () => {
    mockUnzipSync.mockReturnValue({
      'page_001.webp': new Uint8Array([1, 2, 3]),
      'page_002.webp': new Uint8Array([4, 5, 6]),
      'page_003.webp': new Uint8Array([7, 8, 9])
    })

    const db = createMockD1([
      { firstResult: { job_id: 'job-1' } }, // atomic claim succeeds
      { firstResult: { source_id: 'mangadex', manga_id: 'm-1', chapter_number: 1, language: 'en' } },
      { firstResult: null }, // no Available sibling
      {}, // chapters → Processing
      {}, // page inserts (chunked)
      {}, // chapters → Available
      { allResult: { results: [] } } // completeQueueJob update (no-op mock)
    ])
    const storage = createMockR2({
      'temp/job-1.zip': createMockR2Object([0, 1, 2])
    })

    await handleExtractZip(
      { type: 'extract-zip', jobId: 'job-1', mangaId: 'm-1', chapterId: 'c-1', tempR2Key: 'temp/job-1.zip' },
      { DB: db, STORAGE: storage }
    )

    expect(storage.put).toHaveBeenCalledTimes(3)
    expect(storage.put).toHaveBeenCalledWith(
      'manga/m-1/chapters/c-1/pages/1.webp',
      expect.any(ArrayBuffer),
      expect.objectContaining({
        httpMetadata: {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable'
        }
      })
    )
    expect(storage.put).toHaveBeenCalledWith(
      'manga/m-1/chapters/c-1/pages/2.webp',
      expect.any(ArrayBuffer),
      expect.objectContaining({
        httpMetadata: {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable'
        }
      })
    )
    expect(storage.put).toHaveBeenCalledWith(
      'manga/m-1/chapters/c-1/pages/3.webp',
      expect.any(ArrayBuffer),
      expect.objectContaining({
        httpMetadata: {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable'
        }
      })
    )
    expect(storage.delete).toHaveBeenCalledWith('temp/job-1.zip')
  })

  it('marks job failed and rethrows on R2 error', async () => {
    const capturedBinds: unknown[][] = []
    const db = createMockD1([
      { firstResult: { job_id: 'job-fail' } }, // atomic claim succeeds
      { firstResult: { source_id: 'mangadex', manga_id: 'm-1', chapter_number: 1, language: 'en' } },
      { firstResult: null }, // no Available sibling
      {}, // chapters → Processing
      {}, // chapters → Unavailable
      { allResult: { results: [] } }, // purgeChapterPartialPages SELECT pages
      {}, // purgeChapterPartialPages DELETE pages
      { firstResult: null }, // readJobMetadata before failQueueJob
      { onBind: args => capturedBinds.push(args) } // failQueueJob update
    ])
    const storage = createMockR2()

    await expect(
      handleExtractZip(
        { type: 'extract-zip', jobId: 'job-fail', mangaId: 'm-1', chapterId: 'c-1', tempR2Key: 'temp/missing.zip' },
        { DB: db, STORAGE: storage }
      )
    ).rejects.toThrow('ZIP not found in R2')

    expect(capturedBinds.length).toBe(1)
    expect(capturedBinds[0]).toContain('failed')
    expect(storage.put).not.toHaveBeenCalled()
  })

  it('deletes temp ZIP after extraction', async () => {
    mockUnzipSync.mockReturnValue({
      '001.png': new Uint8Array([1])
    })

    const db = createMockD1([
      { firstResult: { job_id: 'job-del' } },
      { firstResult: { source_id: 'comick', manga_id: 'm-2', chapter_number: 1, language: 'en' } },
      { firstResult: null }, // no sibling
      {}, // Processing
      {}, // page insert
      {}, // Available
      { allResult: { results: [] } } // completeQueueJob
    ])
    const storage = createMockR2({
      'temp/job-del.zip': createMockR2Object([0])
    })

    await handleExtractZip(
      { type: 'extract-zip', jobId: 'job-del', mangaId: 'm-2', chapterId: 'c-2', tempR2Key: 'temp/job-del.zip' },
      { DB: db, STORAGE: storage }
    )

    expect(storage.delete).toHaveBeenCalledWith('temp/job-del.zip')
  })

  it('handles empty ZIP gracefully', async () => {
    mockUnzipSync.mockReturnValue({
      'readme.txt': new Uint8Array([1, 2, 3]),
      '.DS_Store': new Uint8Array([0]),
      '__MACOSX/page': new Uint8Array([0])
    })

    const db = createMockD1([
      { firstResult: { job_id: 'job-empty' } }, // claim
      { firstResult: { source_id: 'mangadex', manga_id: 'm-3', chapter_number: 1, language: 'en' } },
      { firstResult: null }, // no sibling
      {}, // Processing
      {}, // chapters → Unavailable
      { allResult: { results: [] } }, // purge SELECT
      {}, // purge DELETE
      { firstResult: null }, // readJobMetadata before failQueueJob
      { onBind: () => {} } // failQueueJob
    ])
    const storage = createMockR2({
      'temp/empty.zip': createMockR2Object([0])
    })

    await expect(
      handleExtractZip(
        { type: 'extract-zip', jobId: 'job-empty', mangaId: 'm-3', chapterId: 'c-3', tempR2Key: 'temp/empty.zip' },
        { DB: db, STORAGE: storage }
      )
    ).rejects.toThrow('No image files found')

    expect(storage.put).not.toHaveBeenCalled()
  })

  it('assigns sequential page numbers in sorted order', async () => {
    mockUnzipSync.mockReturnValue({
      'page_c.webp': new Uint8Array([3]),
      'page_a.webp': new Uint8Array([1]),
      'page_b.webp': new Uint8Array([2])
    })

    const db = createMockD1([
      { firstResult: { job_id: 'job-sort' } },
      { firstResult: { source_id: 'mangadex', manga_id: 'm-4', chapter_number: 1, language: 'en' } },
      { firstResult: null }, // no sibling
      {}, // Processing
      {}, // page inserts
      {}, // Available
      { allResult: { results: [] } } // completeQueueJob
    ])
    const storage = createMockR2({
      'temp/sort.zip': createMockR2Object([0])
    })

    await handleExtractZip(
      { type: 'extract-zip', jobId: 'job-sort', mangaId: 'm-4', chapterId: 'c-4', tempR2Key: 'temp/sort.zip' },
      { DB: db, STORAGE: storage }
    )

    const putCalls = vi.mocked(storage.put).mock.calls
    const basePageKeys = putCalls
      .map(call => call[0])
      .filter((key): key is string => typeof key === 'string' && /pages\/\d+\.webp$/.test(key))
    expect(basePageKeys).toHaveLength(3)
    expect(basePageKeys[0]).toBe('manga/m-4/chapters/c-4/pages/1.webp')
    expect(basePageKeys[1]).toBe('manga/m-4/chapters/c-4/pages/2.webp')
    expect(basePageKeys[2]).toBe('manga/m-4/chapters/c-4/pages/3.webp')
  })
})

// ─── download-pages service ──────────────────────────────

describe('handleDownloadPages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTrySlotFailover.mockResolvedValue({ switched: false })
  })

  it('uploads pages to R2 and marks chapter available', async () => {
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-ok' } }, // atomic claim
      { firstResult: { chapter_number: 1, language: 'en' } }, // chapter row
      { allResult: { results: [] } }, // findProcessingJobsForChapter (no concurrent)
      { firstResult: null }, // no Available sibling
      {}, // chapters status update (Processing)
      { allResult: { results: [] } }, // purge SELECT before rewrite
      {}, // purge DELETE
      {}, // page inserts
      {}, // chapters status update (Available)
      { allResult: { results: [] } } // completeQueueJob
    ])
    const storage = createMockR2()

    mockGetChapterPages.mockResolvedValue([
      { url: 'https://cdn.example/page1.webp' },
      { url: 'https://cdn.example/page2.webp' }
    ])

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-ok',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-1'
      },
      { DB: db, STORAGE: storage }
    )

    expect(storage.put).toHaveBeenCalledTimes(2)
    expect(mockFetchSourcePageImage).toHaveBeenCalledTimes(2)
    expect(storage.put).toHaveBeenCalledWith(
      'manga/m-1/chapters/c-1/pages/1.webp',
      expect.any(ArrayBuffer),
      expect.objectContaining({ httpMetadata: expect.objectContaining({ contentType: 'image/webp' }) })
    )
  })

  it('marks job failed and schedules a Pending retry on source API error', async () => {
    const capturedBinds: unknown[][] = []
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-fail' } }, // atomic claim
      { firstResult: { chapter_number: 1, language: 'en', download_attempt_count: 0 } },
      { allResult: { results: [] } }, // findProcessingJobsForChapter
      { firstResult: null }, // no Available sibling
      {}, // chapters status update (Processing)
      { allResult: { results: [] } }, // purge SELECT before rewrite
      {}, // purge DELETE
      { allResult: { results: [] } }, // catch purge SELECT
      {}, // catch purge DELETE
      { firstResult: null }, // readJobMetadata before failQueueJob
      { onBind: args => capturedBinds.push(args) }, // failQueueJob
      {} // scheduleChapterDownloadRetry → Pending
    ])

    mockGetChapterPages.mockRejectedValue(new Error('MangaDex API error'))

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-fail',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-1'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockGetChapterPages).toHaveBeenCalledWith('mangadex', 'md-c-1')
    expect(mockTrySlotFailover).not.toHaveBeenCalled()
    expect(capturedBinds.length).toBeGreaterThanOrEqual(1)
    expect(capturedBinds.some(args => args.includes('failed'))).toBe(true)
  })

  it('marks Unavailable after download retries are exhausted', async () => {
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-exhaust' } },
      { firstResult: { chapter_number: 1, language: 'en', download_attempt_count: 2 } },
      { allResult: { results: [] } },
      { firstResult: null },
      {},
      { allResult: { results: [] } },
      {},
      { allResult: { results: [] } },
      {},
      { firstResult: null },
      {},
      {}
    ])

    mockGetChapterPages.mockRejectedValue(new Error('gone'))

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-exhaust',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-1'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockGetChapterPages).toHaveBeenCalled()
    expect(mockTrySlotFailover).toHaveBeenCalledWith(
      { DB: db },
      expect.objectContaining({
        mangaId: 'm-1',
        chapterId: 'c-1',
        chapterNumber: 1,
        language: 'en',
        currentSourceId: 'mangadex'
      })
    )
  })

  it('does not Slot-failover before three Download attempts', async () => {
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-fail' } },
      { firstResult: { chapter_number: 1, language: 'en', download_attempt_count: 0 } },
      { allResult: { results: [] } },
      { firstResult: null },
      {},
      { allResult: { results: [] } },
      {},
      { allResult: { results: [] } },
      {},
      { firstResult: null },
      {},
      {}
    ])

    mockGetChapterPages.mockRejectedValue(new Error('MangaDex API error'))

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-fail',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-1'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockTrySlotFailover).not.toHaveBeenCalled()
  })

  it('returns after Slot failover replaces provenance on the third failure', async () => {
    mockTrySlotFailover.mockResolvedValue({
      switched: true,
      fromSourceId: 'mangadex',
      toSourceId: 'flamecomics',
      sourceChapterId: 'fc-1'
    })
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-failovers' } },
      { firstResult: { chapter_number: 12, language: 'en', download_attempt_count: 2 } },
      { allResult: { results: [] } },
      { firstResult: null },
      {},
      { allResult: { results: [] } },
      {},
      { allResult: { results: [] } },
      {},
      { firstResult: null },
      {}
    ])

    mockGetChapterPages.mockRejectedValue(new Error('gone'))

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-failovers',
        mangaId: 'm-1',
        chapterId: 'c-12',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-12'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockTrySlotFailover).toHaveBeenCalled()
  })

  it('marks Unavailable when Slot failover throws on the third failure', async () => {
    mockTrySlotFailover.mockRejectedValue(new Error('D1 unavailable'))
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-failover-throw' } },
      { firstResult: { chapter_number: 12, language: 'en', download_attempt_count: 2 } },
      { allResult: { results: [] } },
      { firstResult: null },
      {},
      { allResult: { results: [] } },
      {},
      { allResult: { results: [] } },
      {},
      { firstResult: null },
      {},
      {}
    ])

    mockGetChapterPages.mockRejectedValue(new Error('gone'))

    await expect(handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-failover-throw',
        mangaId: 'm-1',
        chapterId: 'c-12',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-12'
      },
      { DB: db, STORAGE: createMockR2() }
    )).resolves.toBeUndefined()
  })

  it('skips download when another source already has the chapter available', async () => {
    const db = createMockD1([
      { firstResult: { job_id: 'job-dl-skip' } },
      { firstResult: { chapter_number: 6, language: 'en' } },
      { allResult: { results: [] } }, // concurrent jobs check
      { firstResult: { id: 'available-sibling', pages_count: 18, pagesCount: 18 } },
      {}, // mark Unavailable
      { allResult: { results: [] } }, // findProcessingJobsForChapter (cancel loop)
      { allResult: { results: [] } }, // purge SELECT
      {}, // purge DELETE
      { allResult: { results: [] } } // completeQueueJob
    ])

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-dl-skip',
        mangaId: 'm-1',
        chapterId: 'c-dup',
        sourceId: 'flamecomics',
        sourceChapterId: 'fc-6'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockGetChapterPages).not.toHaveBeenCalled()
  })

  it('acks a queue message whose Source no longer matches the Chapter row', async () => {
    const db = createMockD1([
      { firstResult: { job_id: 'job-stale-src' } },
      {
        firstResult: {
          chapter_number: 4,
          language: 'en',
          source_id: 'mangapill',
          source_chapter_id: 'pill-4',
          sourceId: 'mangapill',
          sourceChapterId: 'pill-4'
        }
      },
      { firstResult: null },
      {}
    ])

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-stale-src',
        mangaId: 'm-1',
        chapterId: 'c-4',
        sourceId: 'mangadex',
        sourceChapterId: 'md-4'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockGetChapterPages).not.toHaveBeenCalled()
  })

  it('releases the Chapter to Pending when skipConcurrent leaves no fresh Job', async () => {
    const now = Date.now()
    const capturedBinds: unknown[][] = []
    const concurrentJob = {
      jobId: 'job-other',
      claimedAt: now,
      metadata: '{"type":"download-pages","chapterId":"c-1"}',
      status: 'processing'
    }
    const db = createMockD1([
      { firstResult: { job_id: 'job-self' } },
      { firstResult: { chapter_number: 1, language: 'en' } },
      { allResult: { results: [concurrentJob] } },
      { firstResult: null },
      { firstResult: null },
      {},
      { allResult: { results: [] } },
      { onBind: args => capturedBinds.push(args) }
    ])

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-self',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-1'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockGetChapterPages).not.toHaveBeenCalled()
    expect(capturedBinds.some(args =>
      args.includes('pending') && args.includes('processing') && args.includes('c-1')
    )).toBe(true)
  })

  it('does not release the Chapter when another fresh download Job remains', async () => {
    const now = Date.now()
    const remainingJob = {
      jobId: 'job-other',
      claimedAt: now,
      metadata: '{"type":"download-pages","chapterId":"c-1"}',
      status: 'processing'
    }
    const capturedBinds: unknown[][] = []
    const db = createMockD1([
      { firstResult: { job_id: 'job-self' } },
      { firstResult: { chapter_number: 1, language: 'en' } },
      { allResult: { results: [remainingJob] } },
      { firstResult: null },
      { firstResult: null },
      {},
      { allResult: { results: [remainingJob] } },
      { onBind: args => capturedBinds.push(args) }
    ])

    await handleDownloadPages(
      {
        type: 'download-pages',
        jobId: 'job-self',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'md-c-1'
      },
      { DB: db, STORAGE: createMockR2() }
    )

    expect(mockGetChapterPages).not.toHaveBeenCalled()
    expect(capturedBinds.some(args =>
      args.includes('pending') && args.includes('processing') && args.includes('c-1')
    )).toBe(false)
  })
})

// ─── sync-chapters service ───────────────────────────────

describe('handleSyncChapters', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function mockDbForDownloadWave(pendingRow: unknown[]) {
    const db = createMockD1([])
    let jobClaimConsumed = false
    let waveClaimed = 0

    function rawForSql(sqlText: string): unknown[][] {
      const lower = sqlText.toLowerCase()
      if (lower.includes('from "chapters"') && lower.includes('source_id')) {
        if (lower.includes('chapter_number') && lower.includes('language') && lower.includes('source_chapter_id')) {
          return waveClaimed > 0 ? [] : [pendingRow]
        }
        if (lower.includes('source_chapter_id') && !lower.includes('chapter_number')) {
          return []
        }
      }
      if (lower.includes('from "chapters"')) {
        return []
      }
      return []
    }

    vi.mocked(db.prepare).mockImplementation((sqlText?: string) => {
      const sql = String(sqlText ?? '')
      const lower = sql.toLowerCase()
      const pendingObjects = (waveClaimed > 0 ? [] : [pendingRow]).map(r => ({
        id: r[0],
        manga_id: r[1],
        source_chapter_id: r[2],
        chapter_number: r[3],
        language: r[4],
        source_id: r[5]
      }))
      return {
        bind: (...args: unknown[]) => {
          const isClaim = sql.includes('INSERT INTO processed_jobs')
          const claimResult = isClaim && !jobClaimConsumed ? { job_id: args[0] } : null
          if (isClaim && claimResult) jobClaimConsumed = true
          if (lower.includes('update "chapters"') && lower.includes('processing')) {
            waveClaimed++
          }
          return {
            all: vi.fn().mockResolvedValue({ results: pendingObjects }),
            first: vi.fn().mockResolvedValue(
              claimResult
              ?? (lower.includes('manga_sources')
                ? { languages: '["en"]', last_metadata_refresh_at: null }
                : lower.includes('count(')
                  ? { count: waveClaimed }
                  : null)
            ),
            run: vi.fn().mockResolvedValue({ success: true, meta: { changes: 1 } }),
            raw: vi.fn().mockResolvedValue(rawForSql(sql))
          }
        },
        all: vi.fn().mockResolvedValue({ results: pendingObjects }),
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ success: true, meta: { changes: 1 } }),
        raw: vi.fn().mockResolvedValue(rawForSql(sql))
      } as ReturnType<D1Database['prepare']>
    })

    return db
  }

  it('marks removed chapters as unavailable', async () => {
    // Capture EVERY bind across all prepared statements, regardless of order.
    const allBinds: unknown[][] = []
    // Drizzle's typed select with fields uses stmt.bind(...).raw() and reads
    // rows as array-of-arrays (column order matches the select clause).
    // select count(*) uses stmt.bind(...).all() reading .results.
    const existingChaptersRaw: unknown[][] = [
      ['chap-1', 'ch1'],
      ['chap-2', 'ch2'],
      ['chap-3', 'ch3']
    ]
    const db = createMockD1([])
    let claimConsumed = false

    function rawForSql(sqlText: string): unknown[][] {
      const lower = sqlText.toLowerCase()
      if (lower.includes('from "chapters"')) return existingChaptersRaw
      return []
    }
    function allForSql(sqlText: string): { results: unknown[] } | null {
      const lower = sqlText.toLowerCase()
      if (lower.includes('count(*)') && lower.includes('manga_translations')) {
        return { results: [{ c: 4 }] } // >= configuredLanguages.length, no refresh
      }
      if (lower.includes('from "pages"')) return { results: [] }
      return null
    }

    vi.mocked(db.prepare).mockImplementation((sqlText?: string) => {
      const sql = String(sqlText ?? '')
      return {
        bind: (...args: unknown[]) => {
          allBinds.push(args)
          const isClaim = sql.includes('INSERT INTO processed_jobs')
          const claimResult = isClaim && !claimConsumed ? { job_id: args[0] } : null
          if (isClaim && claimResult) claimConsumed = true
          const allMatched = allForSql(sql)
          const rawMatched = rawForSql(sql)
          return {
            all: vi.fn().mockResolvedValue(allMatched ?? { results: [] }),
            first: vi.fn().mockResolvedValue(claimResult),
            run: vi.fn().mockResolvedValue({ success: true }),
            raw: vi.fn().mockResolvedValue(rawMatched)
          }
        },
        all: vi.fn().mockResolvedValue({ results: [] }),
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ success: true }),
        raw: vi.fn().mockResolvedValue(rawForSql(sql))
      } as ReturnType<D1Database['prepare']>
    })

    mockGetMangaChapters.mockResolvedValue({
      data: [
        {
          id: 'ch1',
          title: 'Ch 1',
          chapterNumber: 1,
          language: 'en',
          pagesCount: 10,
          isUnavailable: false,
          scanlatorId: null,
          volume: null,
          externalUrl: null
        },
        {
          id: 'ch3',
          title: 'Ch 3',
          chapterNumber: 3,
          language: 'en',
          pagesCount: 8,
          isUnavailable: false,
          scanlatorId: null,
          volume: null,
          externalUrl: null
        }
      ],
      total: 2
    })
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()

    await handleSyncChapters(
      { type: 'sync-chapters', jobId: 'job-sync', mangaId: 'm-1', sourceId: 'mangadex', sourceMangaId: 'md-1' },
      { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: { send: queue.send }, SYNC_DOWNLOAD_QUEUE: { send: downloadQueue.send } }
    )

    expect(mockGetMangaChapters).toHaveBeenCalledWith(
      'md-1',
      expect.objectContaining({
        language: expect.any(Array),
        includeUnavailable: true
      })
    )

    const removedUpdate = allBinds.find(args =>
      args.includes(ChapterStatus.Unavailable) && args.includes('chap-2')
    )
    expect(removedUpdate).toBeDefined()
    expect(removedUpdate).toContain('chap-2')
    expect(removedUpdate).not.toContain('chap-1')
    expect(removedUpdate).not.toContain('chap-3')
  })

  it('queues page downloads when source reports pagesCount=0', async () => {
    const db = mockDbForDownloadWave(['chap-new', 'm-1', 'ch-new', 1, 'en', 'mangahere'])
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()

    mockGetMangaChapters.mockResolvedValue({
      data: [{
        id: 'ch-new',
        title: 'Ch 1',
        chapterNumber: 1,
        language: 'en',
        pagesCount: 0,
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null
      }],
      total: 1
    })

    await handleSyncChapters(
      { type: 'sync-chapters', jobId: 'job-sync', mangaId: 'm-1', sourceId: 'mangahere', sourceMangaId: 'pandora_hearts' },
      { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: { send: queue.send }, SYNC_DOWNLOAD_QUEUE: { send: downloadQueue.send } }
    )

    expect(downloadQueue.send).toHaveBeenCalledTimes(1)
    expect(downloadQueue.send).toHaveBeenCalledWith(expect.objectContaining({
      type: 'download-pages',
      mangaId: 'm-1',
      chapterId: 'chap-new',
      sourceId: 'mangahere',
      sourceChapterId: 'ch-new'
    }))
  })

  it('queues page downloads when source reports pagesCount>0 (MangaDex)', async () => {
    // Regression: MangaDex is the only source that surfaces real page counts
    // on the chapter-list endpoint. New chapters arrive with pagesCount>0 but
    // no images in R2 — they must still dispatch download-pages.
    const db = mockDbForDownloadWave(['chap-md', 'm-1', 'ch-md', 1, 'en', 'mangadex'])
    const queue = createMockQueue()
    const downloadQueue = createMockQueue()

    mockGetMangaChapters.mockResolvedValue({
      data: [{
        id: 'ch-md',
        title: 'Ch 1',
        chapterNumber: 1,
        language: 'en',
        pagesCount: 8,
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null
      }],
      total: 1
    })

    await handleSyncChapters(
      { type: 'sync-chapters', jobId: 'job-sync', mangaId: 'm-1', sourceId: 'mangadex', sourceMangaId: 'md-1' },
      { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: { send: queue.send }, SYNC_DOWNLOAD_QUEUE: { send: downloadQueue.send } }
    )

    expect(downloadQueue.send).toHaveBeenCalledTimes(1)
    expect(downloadQueue.send).toHaveBeenCalledWith(expect.objectContaining({
      type: 'download-pages',
      mangaId: 'm-1',
      chapterId: 'chap-md',
      sourceId: 'mangadex',
      sourceChapterId: 'ch-md'
    }))
  })
})
