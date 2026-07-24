import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MangaStatus } from '@skald-scan/sources'

import { handleResolveFallback } from '../services/resolve-fallback'

const {
  mockClaimQueueJob,
  mockCompleteQueueJob,
  mockFailQueueJob,
  mockSearchManga,
  mockGetManga,
  mockLinkMangaSource,
  mockGet,
  mockAll
} = vi.hoisted(() => ({
  mockClaimQueueJob: vi.fn(),
  mockCompleteQueueJob: vi.fn(),
  mockFailQueueJob: vi.fn(),
  mockSearchManga: vi.fn(),
  mockGetManga: vi.fn(),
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
  getSourceOrchestrator: vi.fn(() => ({
    searchManga: mockSearchManga
  })),
  getSource: vi.fn(() => ({
    getManga: mockGetManga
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
    mockGetManga.mockImplementation(async (id: string) => ({
      id,
      title: id === 'exact-match' ? 'Star-Fostered Swordmaster' : 'Star-Embracing Swordmaster',
      description: id === 'exact-match'
        ? 'A swordmaster reborn into a noble family.'
        : 'A swordmaster reborn into a noble family and trains hard.',
      status: MangaStatus.Ongoing,
      tags: [],
      author: null,
      artist: null,
      coverUrl: null,
      translations: {
        titles: {
          en: id === 'exact-match' ? 'Star-Fostered Swordmaster' : 'Star-Embracing Swordmaster'
        },
        descriptions: {
          en: id === 'exact-match'
            ? 'A swordmaster reborn into a noble family.'
            : 'A swordmaster reborn into a noble family and trains hard.'
        },
        altTitles: {},
        tags: {}
      }
    }))
  })

  it('auto-links exact match-key candidates and persists Mid suggestions', async () => {
    mockSearchManga.mockResolvedValue([
      {
        sourceId: 'comick',
        sourceName: 'ComicK',
        durationMs: 1,
        data: [
          {
            id: 'exact-match',
            title: 'Star-Fostered Swordmaster',
            description: 'A swordmaster reborn into a noble family.',
            coverUrl: null,
            status: MangaStatus.Ongoing,
            tags: []
          },
          {
            id: 'near-match',
            title: 'Star-Embracing Swordmaster',
            description: null,
            coverUrl: null,
            status: MangaStatus.Ongoing,
            tags: []
          }
        ]
      }
    ])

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
        candidates: expect.arrayContaining([
          expect.objectContaining({
            sourceMangaId: 'near-match',
            tier: 'mid'
          })
        ])
      })
    )
  })

  it('skips metadata-only sources from candidate pool', async () => {
    mockSearchManga.mockResolvedValue([
      {
        sourceId: 'anilist',
        sourceName: 'AniList',
        durationMs: 1,
        data: [{
          id: 'anilist:1',
          title: 'Star-Fostered Swordmaster',
          description: 'Same description',
          coverUrl: null,
          status: MangaStatus.Ongoing,
          tags: []
        }]
      }
    ])

    await handleResolveFallback({
      type: 'resolve-fallback',
      jobId: 'job-1',
      mangaId: 'manga-1'
    }, { DB: {} as D1Database, SYNC_QUEUE: { send: vi.fn() } })

    expect(mockLinkMangaSource).not.toHaveBeenCalled()
    expect(mockGetManga).not.toHaveBeenCalled()
    expect(mockCompleteQueueJob).toHaveBeenCalledWith(
      expect.anything(),
      'job-1',
      expect.objectContaining({
        candidates: []
      })
    )
  })
})
