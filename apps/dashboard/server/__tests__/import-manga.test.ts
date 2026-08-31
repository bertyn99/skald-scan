import { beforeEach, describe, expect, it, vi } from 'vitest'

import { handleImportManga } from '../services/import-manga'

const {
  mockClaimQueueJob,
  mockCompleteQueueJob,
  mockFailQueueJob,
  mockGetManga,
  mockDispatchSyncQueueMessage,
  mockRefreshTranslationsFromSource,
  mockFindMangaIdByCanonicalMatchKey,
  mockMergeImportStubIntoOwner,
  mockResolveImportMangaId,
  mockEnsureMangaReadyForImport,
  mockFindSourceRowOnManga,
  mockMirrorCoverToR2,
  mockUpdate,
  mockInsert
} = vi.hoisted(() => ({
  mockClaimQueueJob: vi.fn(),
  mockCompleteQueueJob: vi.fn(),
  mockFailQueueJob: vi.fn(),
  mockGetManga: vi.fn(),
  mockDispatchSyncQueueMessage: vi.fn(),
  mockRefreshTranslationsFromSource: vi.fn(),
  mockFindMangaIdByCanonicalMatchKey: vi.fn(),
  mockMergeImportStubIntoOwner: vi.fn(),
  mockResolveImportMangaId: vi.fn(),
  mockEnsureMangaReadyForImport: vi.fn(),
  mockFindSourceRowOnManga: vi.fn(),
  mockMirrorCoverToR2: vi.fn(),
  mockUpdate: vi.fn(),
  mockInsert: vi.fn()
}))

vi.mock('../utils/storage', () => ({
  claimQueueJob: mockClaimQueueJob,
  completeQueueJob: mockCompleteQueueJob,
  failQueueJob: mockFailQueueJob
}))

vi.mock('../utils/sources', () => ({
  getSources: vi.fn(() => ({
    listing: () => ({
      manga: mockGetManga
    })
  }))
}))

vi.mock('../utils/import-languages', () => ({
  resolveFirstImportLanguages: vi.fn(() => ['en'])
}))

vi.mock('../utils/sync-queue', () => ({
  dispatchSyncQueueMessage: mockDispatchSyncQueueMessage
}))

vi.mock('../utils/translations', () => ({
  refreshTranslationsFromSource: mockRefreshTranslationsFromSource
}))

vi.mock('../utils/cover', () => ({
  canonicalCoverApiPath: vi.fn((id: string) => `/api/manga/${id}/cover`),
  mirrorCoverToR2: mockMirrorCoverToR2
}))

vi.mock('../utils/media-ssrf', () => ({
  isExternalCoverUrl: vi.fn(() => false)
}))

vi.mock('../utils/nitro-cache', () => ({
  invalidateCatalogListCache: vi.fn().mockResolvedValue(undefined),
  invalidateEngagementCaches: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('../services/resolve-manga-import', () => ({
  ensureMangaReadyForImport: mockEnsureMangaReadyForImport,
  mergeImportStubIntoOwner: mockMergeImportStubIntoOwner,
  resolveImportMangaId: mockResolveImportMangaId
}))

vi.mock('../queries/manga', () => ({
  findMangaIdByCanonicalMatchKey: mockFindMangaIdByCanonicalMatchKey
}))

vi.mock('../queries/sources', () => ({
  findSourceRowOnManga: mockFindSourceRowOnManga
}))

vi.mock('../services/popularity/taxonomy-write', () => ({
  applyTaxonomyFromImport: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('drizzle-orm/d1', () => ({
  drizzle: vi.fn().mockReturnValue({
    insert: mockInsert,
    update: mockUpdate
  })
}))

describe('handleImportManga', () => {
  const env = {
    DB: {} as D1Database,
    STORAGE: { put: vi.fn(), get: vi.fn() },
    SYNC_QUEUE: { send: vi.fn() }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockClaimQueueJob.mockResolvedValue(true)
    mockCompleteQueueJob.mockResolvedValue(undefined)
    mockFailQueueJob.mockResolvedValue(undefined)
    mockDispatchSyncQueueMessage.mockResolvedValue(undefined)
    mockRefreshTranslationsFromSource.mockResolvedValue(undefined)
    mockEnsureMangaReadyForImport.mockResolvedValue(undefined)
    mockResolveImportMangaId.mockResolvedValue('stub-manga')
    mockFindMangaIdByCanonicalMatchKey.mockResolvedValue('owner-manga')
    mockMergeImportStubIntoOwner.mockResolvedValue(true)
    mockFindSourceRowOnManga.mockResolvedValue({ id: 'source-row-1' })
    mockGetManga.mockResolvedValue({
      title: 'Pandora Hearts',
      description: 'A story',
      coverUrl: null,
      status: 'completed',
      author: 'Author',
      artist: null,
      tags: [],
      translations: {
        titles: { en: 'Pandora Hearts' }
      }
    })

    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined)
      })
    })
    mockInsert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined)
    })
  })

  it('merges prepared stub into owner and completes job with owner mangaId', async () => {
    await handleImportManga({
      type: 'import-manga',
      jobId: 'job-1',
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts',
      libraryMangaId: 'stub-manga'
    }, env)

    expect(mockMergeImportStubIntoOwner).toHaveBeenCalledWith(
      expect.anything(),
      'stub-manga',
      'owner-manga',
      'mangahere'
    )
    expect(mockCompleteQueueJob).toHaveBeenCalledWith(
      env.DB,
      'job-1',
      { mangaId: 'owner-manga' }
    )
  })

  it('does not overwrite canonical identity when linking a new source onto existing manga', async () => {
    mockResolveImportMangaId.mockResolvedValue('lib-1')
    mockFindSourceRowOnManga.mockResolvedValue(null)
    const set = vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined)
    })
    mockUpdate.mockReturnValue({ set })

    await handleImportManga({
      type: 'import-manga',
      jobId: 'job-2',
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts'
    }, env)

    expect(set).toHaveBeenCalled()
    const patch = set.mock.calls[0]?.[0] as Record<string, unknown>
    expect(patch).not.toHaveProperty('canonicalOriginalTitle')
    expect(patch).not.toHaveProperty('canonicalOriginalLang')
    expect(patch).not.toHaveProperty('canonicalMatchKey')
  })
})
