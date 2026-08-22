import { beforeEach, describe, expect, it, vi } from 'vitest'

import { handleResolveFallback } from '../services/resolve-fallback'

const {
  mockClaimQueueJob,
  mockCompleteQueueJob,
  mockFailQueueJob,
  mockFallback,
  mockLinkMangaSource,
  mockGet,
  mockAll
} = vi.hoisted(() => ({
  mockClaimQueueJob: vi.fn(),
  mockCompleteQueueJob: vi.fn(),
  mockFailQueueJob: vi.fn(),
  mockFallback: vi.fn(),
  mockLinkMangaSource: vi.fn(),
  mockGet: vi.fn(),
  mockAll: vi.fn()
}))

vi.mock('../utils/storage', () => ({
  claimQueueJob: mockClaimQueueJob,
  completeQueueJob: mockCompleteQueueJob,
  failQueueJob: mockFailQueueJob
}))

vi.mock('../utils/sources', () => ({
  getSources: vi.fn(() => ({
    fallback: mockFallback
  }))
}))

vi.mock('../services/link-manga-source', () => ({
  linkMangaSource: mockLinkMangaSource
}))

vi.mock('drizzle-orm/d1', () => ({
  drizzle: vi.fn(() => ({
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          get: mockGet,
          all: mockAll
        }))
      }))
    }))
  }))
}))

const mangaRow = {
  title: 'Star-Fostered Swordmaster',
  description: 'A swordmaster reborn into a noble family.',
  canonicalMatchKey: 'starfosteredswordmaster',
  canonicalOriginalTitle: 'Star-Fostered Swordmaster'
}

describe('handleResolveFallback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockClaimQueueJob.mockResolvedValue(true)
    mockCompleteQueueJob.mockResolvedValue(undefined)
    mockGet.mockResolvedValue(mangaRow)
    mockAll.mockResolvedValue([])
    mockLinkMangaSource.mockResolvedValue({ sourceRowId: 'src-row', syncJobId: 'sync-job' })
  })

  it('auto-links High candidates and persists Mid suggestions', async () => {
    mockFallback.mockResolvedValue({
      high: [{
        payload: {
          sourceId: 'comick',
          sourceName: 'ComicK',
          sourceMangaId: 'exact-match',
          title: 'Star-Fostered Swordmaster',
          description: 'A swordmaster reborn into a noble family.',
          descriptionSource: 'search',
          coverUrl: null,
          chapterCount: null,
          score: 1,
          titleScore: 1,
          descriptionScore: 1,
          tier: 'high',
          reason: 'exact match-key'
        },
        sourceManga: { id: 'exact-match', title: 'Star-Fostered Swordmaster' }
      }],
      mid: [{
        sourceId: 'comick',
        sourceName: 'ComicK',
        sourceMangaId: 'near-match',
        title: 'Star-Embracing Swordmaster',
        description: null,
        descriptionSource: 'missing',
        coverUrl: null,
        chapterCount: 88,
        score: 0.5,
        titleScore: 0.5,
        descriptionScore: 0,
        tier: 'mid',
        reason: 'title similarity'
      }],
      nearMisses: [],
      libraryDescription: mangaRow.description
    })

    await handleResolveFallback({
      type: 'resolve-fallback',
      jobId: 'job-1',
      mangaId: 'manga-1'
    }, { DB: {} as D1Database, SYNC_QUEUE: { send: vi.fn() } })

    expect(mockLinkMangaSource).toHaveBeenCalledTimes(1)
    expect(mockLinkMangaSource).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        mangaId: 'manga-1',
        sourceId: 'comick',
        sourceMangaId: 'exact-match'
      })
    )

    expect(mockCompleteQueueJob).toHaveBeenCalledWith(
      expect.anything(),
      'job-1',
      expect.objectContaining({
        mangaId: 'manga-1',
        libraryDescription: mangaRow.description,
        candidates: expect.arrayContaining([
          expect.objectContaining({
            sourceMangaId: 'near-match',
            tier: 'mid'
          })
        ])
      })
    )
  })

  it('does not link when Fallback returns no Content Source candidates', async () => {
    mockFallback.mockResolvedValue({
      high: [],
      mid: [],
      nearMisses: [],
      libraryDescription: mangaRow.description
    })

    await handleResolveFallback({
      type: 'resolve-fallback',
      jobId: 'job-1',
      mangaId: 'manga-1'
    }, { DB: {} as D1Database, SYNC_QUEUE: { send: vi.fn() } })

    expect(mockLinkMangaSource).not.toHaveBeenCalled()
    expect(mockCompleteQueueJob).toHaveBeenCalledWith(
      expect.anything(),
      'job-1',
      expect.objectContaining({
        candidates: []
      })
    )
  })
})
