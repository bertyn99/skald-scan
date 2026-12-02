import { beforeEach, describe, expect, it, vi } from 'vitest'

import { QueueRetryAfterError } from '../utils/queue-errors.ts'
import type { RequestLogger } from '../utils/logger.ts'
import type { DownloadPagesQueueMessage } from '../utils/storage.ts'

const mockAdmitDownloadWave = vi.hoisted(() => vi.fn(async () => ({ dispatched: 0, failures: [] })))
const mockGetChapterPages = vi.hoisted(() => vi.fn())
const mockAssertSourceRequestAllowed = vi.hoisted(() => vi.fn())

vi.mock('../utils/download-wave.ts', () => ({
  admitDownloadWave: mockAdmitDownloadWave
}))

vi.mock('../utils/sources.ts', () => ({
  getSources: vi.fn(() => ({
    pages: mockGetChapterPages
  })),
  isContentSource: () => true
}))

vi.mock('../utils/source-rate-limit.ts', () => ({
  createSourceRateLimitStore: () => ({}),
  assertSourceRequestAllowed: mockAssertSourceRequestAllowed,
  handleSourceRateLimitResponse: vi.fn()
}))

vi.mock('../utils/slot-failover.ts', () => ({
  trySlotFailover: vi.fn(async () => ({ switched: false }))
}))

vi.mock('../utils/cover.ts', () => ({
  fetchSourcePageImage: vi.fn()
}))

vi.mock('../utils/store-ingested-page.ts', () => ({
  storeIngestedPage: vi.fn()
}))

vi.mock('../utils/jsquash-init.ts', () => ({
  ensureJsquashInit: vi.fn(),
  resetJsquashInit: vi.fn()
}))

vi.mock('../utils/chapter-operations.ts', () => ({
  purgeChapterPartialPages: vi.fn(),
  purgeR2BaseKeys: vi.fn(),
  purgeChapterStorage: vi.fn()
}))

vi.mock('../utils/media-cdn-edge-cache.ts', () => ({
  getMediaCdnPublicOrigin: () => null,
  purgeChapterPageMediaEdgeCache: vi.fn()
}))

function createMockD1(statements: Array<{
  firstResult?: Record<string, unknown> | null
  allResult?: { results: Record<string, unknown>[] }
}> = []) {
  const queue = [...statements]
  return {
    prepare: vi.fn(() => {
      const stmt = queue.shift() ?? {}
      const allResult = stmt.allResult ?? (
        stmt.firstResult ? { results: [stmt.firstResult] } : { results: [] }
      )
      const rawResult = stmt.allResult
        ? stmt.allResult.results.map(row => Object.values(row))
        : stmt.firstResult
          ? [Object.values(stmt.firstResult)]
          : []
      return {
        bind: () => ({
          all: vi.fn().mockResolvedValue(allResult),
          first: vi.fn().mockResolvedValue(stmt.firstResult ?? null),
          run: vi.fn().mockResolvedValue({ success: true }),
          raw: vi.fn().mockResolvedValue(rawResult)
        }),
        all: vi.fn().mockResolvedValue(allResult),
        first: vi.fn().mockResolvedValue(stmt.firstResult ?? null),
        run: vi.fn().mockResolvedValue({ success: true }),
        raw: vi.fn().mockResolvedValue(rawResult)
      }
    }),
    batch: vi.fn().mockResolvedValue([]),
    exec: vi.fn().mockResolvedValue({ success: true })
  }
}

function createJobLog(): RequestLogger {
  return {
    set: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    getContext: () => ({}),
    emit: vi.fn()
  } as unknown as RequestLogger
}

const mangadexMessage: DownloadPagesQueueMessage = {
  type: 'download-pages',
  jobId: 'job-1',
  mangaId: 'm-1',
  chapterId: 'c-4',
  sourceId: 'mangadex',
  sourceChapterId: 'md-4'
}

describe('handleDownloadPages source switch', () => {
  beforeEach(() => {
    mockAdmitDownloadWave.mockClear()
    mockGetChapterPages.mockClear()
    mockAssertSourceRequestAllowed.mockReset()
    mockAssertSourceRequestAllowed.mockImplementation(async () => {
      throw new QueueRetryAfterError('Source mangadex exceeded per-minute request window', 60)
    })
  })

  it('acks a MangaDex message after the Chapter moved to MangaPill', async () => {
    const { handleDownloadPages } = await import('../handlers/download-pages.ts')
    const db = createMockD1([
      { firstResult: { job_id: 'job-1' } },
      {
        firstResult: {
          chapterNumber: 4,
          language: 'en',
          downloadAttemptCount: 0,
          sourceId: 'mangapill',
          sourceChapterId: 'pill-4'
        }
      },
      { firstResult: null },
      {}
    ])

    await handleDownloadPages(
      mangadexMessage,
      { DB: db as never, STORAGE: {} as never, SYNC_DOWNLOAD_QUEUE: {} as never },
      createJobLog()
    )

    expect(mockGetChapterPages).not.toHaveBeenCalled()
    expect(mockAssertSourceRequestAllowed).not.toHaveBeenCalled()
  })

  it('does not admit a new Download wave on 429 retry-after', async () => {
    const { handleDownloadPages } = await import('../handlers/download-pages.ts')
    const db = createMockD1([
      { firstResult: { job_id: 'job-1' } },
      {
        firstResult: {
          chapterNumber: 4,
          language: 'en',
          downloadAttemptCount: 0,
          sourceId: 'mangadex',
          sourceChapterId: 'md-4'
        }
      },
      { firstResult: null },
      {}
    ])

    await expect(handleDownloadPages(
      mangadexMessage,
      { DB: db as never, STORAGE: {} as never, SYNC_DOWNLOAD_QUEUE: {} as never },
      createJobLog()
    )).rejects.toBeInstanceOf(QueueRetryAfterError)

    expect(mockAdmitDownloadWave).not.toHaveBeenCalled()
    expect(mockGetChapterPages).not.toHaveBeenCalled()
  }, 15_000)
})
