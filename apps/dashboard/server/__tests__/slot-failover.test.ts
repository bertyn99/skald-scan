import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ChapterStatus } from '@skald-scan/shared'

import {
  matchRemoteChapterForSlot,
  orderSlotFailoverSources,
  trySlotFailover
} from '../utils/slot-failover'

const mockListingChapters = vi.hoisted(() => vi.fn())
const mockListSummaries = vi.hoisted(() => vi.fn())
const mockUpdateChapter = vi.hoisted(() => vi.fn())

vi.mock('../utils/sources', () => ({
  getSources: () => ({
    listing: ({ sourceId, listingId }: { sourceId: string, listingId: string }) => ({
      chapters: (opts: unknown) => mockListingChapters(sourceId, listingId, opts)
    })
  }),
  isContentSource: (id: string) => id !== 'anilist'
}))

vi.mock('../queries/sources', () => ({
  listMangaSourceSummaries: (...args: unknown[]) => mockListSummaries(...args)
}))

vi.mock('../queries/chapters', () => ({
  updateChapterById: (...args: unknown[]) => mockUpdateChapter(...args)
}))

vi.mock('../utils/drizzle', () => ({
  useDrizzle: (db: unknown) => db
}))

function linked(
  sourceId: string,
  extras?: { syncPriority?: number | null, sourceMangaId?: string | null }
) {
  return {
    sourceId,
    sourceMangaId: extras?.sourceMangaId === undefined ? `${sourceId}-manga` : extras.sourceMangaId,
    syncPriority: extras?.syncPriority === undefined ? 0 : extras.syncPriority
  }
}

describe('orderSlotFailoverSources', () => {
  it('skips the current Source, Metadata Sources, and links with no listing id', () => {
    const ordered = orderSlotFailoverSources({
      currentSourceId: 'mangadex',
      isContentSource: id => id !== 'anilist',
      linked: [
        linked('mangadex', { syncPriority: 0 }),
        linked('anilist', { syncPriority: 1 }),
        linked('flamecomics', { syncPriority: 2, sourceMangaId: null }),
        linked('comick', { syncPriority: 3 })
      ]
    })

    expect(ordered.map(s => s.sourceId)).toEqual(['comick'])
  })

  it('puts Link rank first, then unranked Content Sources', () => {
    const ordered = orderSlotFailoverSources({
      currentSourceId: 'mangadex',
      isContentSource: () => true,
      linked: [
        linked('japscan', { syncPriority: null }),
        linked('flamecomics', { syncPriority: 1 }),
        linked('comick', { syncPriority: 0 }),
        linked('mangadex', { syncPriority: 0 })
      ]
    })

    expect(ordered.map(s => s.sourceId)).toEqual(['comick', 'flamecomics', 'japscan'])
  })
})

describe('matchRemoteChapterForSlot', () => {
  it('returns the remote id for the same Chapter slot', () => {
    expect(matchRemoteChapterForSlot(
      [
        { id: 'fc-11', chapterNumber: 11, language: 'en', isUnavailable: false },
        { id: 'fc-12', chapterNumber: 12, language: 'en', isUnavailable: false }
      ],
      12,
      'EN'
    )).toEqual({ sourceChapterId: 'fc-12' })
  })

  it('skips a DMCA listing and a different language', () => {
    expect(matchRemoteChapterForSlot(
      [
        { id: 'fc-12-dead', chapterNumber: 12, language: 'en', isUnavailable: true },
        { id: 'fc-12-fr', chapterNumber: 12, language: 'fr', isUnavailable: false }
      ],
      12,
      'en'
    )).toBeNull()
  })
})

describe('trySlotFailover', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdateChapter.mockResolvedValue(undefined)
  })

  it('replaces provenance with the next ranked Content Source that has the slot', async () => {
    mockListSummaries.mockResolvedValue([
      linked('mangadex', { syncPriority: 0 }),
      linked('anilist', { syncPriority: 1 }),
      linked('flamecomics', { syncPriority: 2 })
    ])
    mockListingChapters.mockResolvedValue({
      data: [
        { id: 'fc-12', chapterNumber: 12, language: 'en', isUnavailable: false }
      ]
    })

    const result = await trySlotFailover(
      { DB: {} as never },
      {
        mangaId: 'm-1',
        chapterId: 'c-12',
        chapterNumber: 12,
        language: 'en',
        currentSourceId: 'mangadex'
      }
    )

    expect(result).toEqual({
      switched: true,
      fromSourceId: 'mangadex',
      toSourceId: 'flamecomics',
      sourceChapterId: 'fc-12'
    })
    expect(mockListingChapters).toHaveBeenCalledWith(
      'flamecomics',
      'flamecomics-manga',
      expect.objectContaining({ language: ['en'], includeUnavailable: true })
    )
    expect(mockUpdateChapter).toHaveBeenCalledWith(
      {},
      'c-12',
      expect.objectContaining({
        sourceId: 'flamecomics',
        sourceChapterId: 'fc-12',
        status: ChapterStatus.Pending,
        downloadAttemptCount: 0,
        pagesCount: 0
      })
    )
  })

  it('does not switch when no other Content Source has the slot', async () => {
    mockListSummaries.mockResolvedValue([
      linked('mangadex', { syncPriority: 0 }),
      linked('flamecomics', { syncPriority: 1 })
    ])
    mockListingChapters.mockResolvedValue({
      data: [
        { id: 'fc-12-fr', chapterNumber: 12, language: 'fr', isUnavailable: false }
      ]
    })

    await expect(trySlotFailover(
      { DB: {} as never },
      {
        mangaId: 'm-1',
        chapterId: 'c-12',
        chapterNumber: 12,
        language: 'en',
        currentSourceId: 'mangadex'
      }
    )).resolves.toEqual({ switched: false })
    expect(mockUpdateChapter).not.toHaveBeenCalled()
  })

  it('returns switched false when listing linked Sources throws', async () => {
    mockListSummaries.mockRejectedValue(new Error('D1 unavailable'))

    await expect(trySlotFailover(
      { DB: {} as never },
      {
        mangaId: 'm-1',
        chapterId: 'c-12',
        chapterNumber: 12,
        language: 'en',
        currentSourceId: 'mangadex'
      }
    )).resolves.toEqual({ switched: false })
    expect(mockUpdateChapter).not.toHaveBeenCalled()
  })
})
