import { describe, expect, it, vi } from 'vitest'

import sourcesListHandler from '../api/manga/[mangaId]/sources.get'
import sourceSyncHandler from '../api/manga/[mangaId]/sources/[sourceRowId]/sync.post'
import sourceUpdateHandler from '../api/manga/[mangaId]/sources/[sourceRowId].put'
import fallbackHandler from '../api/manga/[mangaId]/fallback.post'
import fallbackCandidatesHandler from '../api/manga/[mangaId]/fallback-candidates.get'
import sourceLinkHandler from '../api/manga/[mangaId]/sources/link.post'
import syncHandler from '../api/manga/[mangaId]/sync.post'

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

// Mock @skald-scan/sources for the sources.get handler
vi.mock('@skald-scan/sources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@skald-scan/sources')>()
  const mockGet = vi.fn((sourceId: string) => {
    if (sourceId === 'mangadex') return { name: 'MangaDex' }
    if (sourceId === 'comick') return { name: 'ComicK', getManga: vi.fn() }
    return undefined
  })
  const mockRequire = vi.fn((sourceId: string) => {
    const source = mockGet(sourceId)
    if (!source) {
      throw new Error(`Unknown source: ${sourceId}`)
    }
    return source
  })
  return {
    ...actual,
    BUILTIN_SOURCES: [],
    createDefaultRegistry: vi.fn(() => ({ get: mockGet, require: mockRequire }))
  }
})

const mockLinkMangaSource = vi.hoisted(() => vi.fn())

vi.mock('../services/link-manga-source', () => ({
  linkMangaSource: mockLinkMangaSource
}))

// Full mangaSources row (SELECT * order) used by getPrimarySourceRow
function fullSourceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'src-row-1',
    manga_id: 'manga-1',
    source_id: 'mangadex',
    source_manga_id: 'md-123',
    source_url: null,
    original_title: null,
    original_lang: null,
    match_key: null,
    per_locale_titles: null,
    sync_priority: 0,
    auto_sync_enabled: 1,
    sync_status: 'idle',
    last_synced_at: 1000,
    last_error: null,
    remote_chapter_count: 42,
    languages: '["en","fr"]',
    last_metadata_refresh_at: 2000,
    created_at: 1000,
    updated_at: 2000,
    ...overrides
  }
}

// ─── GET sources listing ─────────────────────────────────

describe('GET /api/manga/:mangaId/sources', () => {
  it('returns all sources for a manga with resolved sourceName', async () => {
    const db = createMockD1([{
      allResult: {
        results: [
          // Columns in SELECT order: id, sourceId, sourceMangaId, sourceUrl,
          // originalTitle, syncPriority, autoSyncEnabled, syncStatus, lastSyncedAt,
          // lastError, remoteChapterCount, languages, lastMetadataRefreshAt
          {
            id: 'src-1', source_id: 'mangadex', source_manga_id: 'md-123',
            source_url: null, original_title: null,
            sync_priority: 0, auto_sync_enabled: 1, sync_status: 'idle',
            last_synced_at: 1000, last_error: null,
            remote_chapter_count: 42, languages: '["en","fr"]',
            last_metadata_refresh_at: 2000
          },
          {
            id: 'src-2', source_id: 'comick', source_manga_id: 'ck-456',
            source_url: null, original_title: null,
            sync_priority: 1, auto_sync_enabled: 1, sync_status: 'idle',
            last_synced_at: 2000, last_error: null,
            remote_chapter_count: 10, languages: '["en"]',
            last_metadata_refresh_at: 3000
          }
        ]
      }
    }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' }
    })

    const result = await sourcesListHandler(event)

    expect(result.sources).toHaveLength(2)
    expect(result.sources[0]).toMatchObject({
      id: 'src-1',
      sourceId: 'mangadex',
      sourceName: 'MangaDex',
      sourceMangaId: 'md-123',
      syncPriority: 0,
      syncStatus: 'idle',
      lastSyncedAt: 1000,
      lastError: null,
      remoteChapterCount: 42,
      languages: ['en', 'fr'],
      lastMetadataRefreshAt: 2000
    })
    expect(result.sources[1].sourceName).toBe('ComicK')
    expect(result.sources[1].syncPriority).toBe(1)
  })

  it('returns empty sources array when no sources linked', async () => {
    const db = createMockD1([{ allResult: { results: [] } }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-empty' }
    })

    const result = await sourcesListHandler(event)

    expect(result.sources).toEqual([])
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1' }
    })
    await expectThrowWithStatus(403)(() => sourcesListHandler(event))
  })
})

// ─── POST per-source sync ────────────────────────────────

describe('POST /api/manga/:mangaId/sources/:sourceRowId/sync', () => {
  it('triggers sync for a specific source row and returns jobId', async () => {
    const queue = createMockQueue()
    const db = createMockD1([
      // SELECT: id, sourceId, sourceMangaId, mangaId
      {
        firstResult: {
          id: 'src-1', source_id: 'mangadex', source_manga_id: 'md-123',
          manga_id: 'manga-1'
        }
      },
      { runResult: { success: true } } // update sync status
    ])
    const event = createAdminEvent({
      env: { DB: db, SYNC_QUEUE: queue },
      params: { mangaId: 'manga-1', sourceRowId: 'src-1' }
    })

    const result = await sourceSyncHandler(event)

    expect(result.jobId).toMatch(UUID_RE)
    expect(queue._sent).toHaveLength(1)
    expect(queue._sent[0]).toMatchObject({
      type: 'sync-chapters',
      mangaId: 'manga-1',
      sourceId: 'mangadex',
      sourceMangaId: 'md-123'
    })
    expect((queue._sent[0] as { jobId: string }).jobId).toBe(result.jobId)
  })

  it('returns 404 when sourceRowId not found', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', sourceRowId: 'nonexistent' }
    })
    await expectThrowWithStatus(404)(() => sourceSyncHandler(event))
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1', sourceRowId: 'src-1' }
    })
    await expectThrowWithStatus(403)(() => sourceSyncHandler(event))
  })
})

// ─── PUT update source settings ──────────────────────────

describe('PUT /api/manga/:mangaId/sources/:sourceRowId', () => {
  it('demotes other sources and promotes selected to primary', async () => {
    const db = createMockD1([
      { firstResult: { id: 'src-2' } }, // verify exists (SELECT id)
      { runResult: { success: true } }, // demote all
      { runResult: { success: true } } // promote selected
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', sourceRowId: 'src-2' },
      body: { syncPriority: 1 }
    })

    const result = await sourceUpdateHandler(event)

    expect(result).toEqual({ success: true })
  })

  it('updates autoSyncEnabled', async () => {
    const db = createMockD1([
      { firstResult: { id: 'src-1' } }, // verify exists (SELECT id)
      { runResult: { success: true } }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', sourceRowId: 'src-1' },
      body: { autoSyncEnabled: false }
    })

    const result = await sourceUpdateHandler(event)

    expect(result).toEqual({ success: true })
  })

  it('returns 404 when source row not found', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1', sourceRowId: 'nonexistent' },
      body: { autoSyncEnabled: true }
    })
    await expectThrowWithStatus(404)(() => sourceUpdateHandler(event))
  })

  it('rejects request with no update fields', async () => {
    const event = createAdminEvent({
      params: { mangaId: 'manga-1', sourceRowId: 'src-1' },
      body: {}
    })
    await expectThrowWithStatus(400)(() => sourceUpdateHandler(event))
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1', sourceRowId: 'src-1' },
      body: { autoSyncEnabled: true }
    })
    await expectThrowWithStatus(403)(() => sourceUpdateHandler(event))
  })
})

// ─── POST fallback discovery ─────────────────────────────

describe('POST /api/manga/:mangaId/fallback', () => {
  it('triggers fallback discovery and returns jobId', async () => {
    const queue = createMockQueue()
    const db = createMockD1([{
      // SELECT: id (manga table)
      firstResult: { id: 'manga-1' }
    }])
    const event = createAdminEvent({
      env: { DB: db, SYNC_QUEUE: queue },
      params: { mangaId: 'manga-1' }
    })

    const result = await fallbackHandler(event)

    expect(result.jobId).toMatch(UUID_RE)
    expect(queue._sent).toHaveLength(1)
    expect(queue._sent[0]).toMatchObject({
      type: 'resolve-fallback',
      mangaId: 'manga-1'
    })
  })

  it('returns 404 when manga not found', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'nonexistent' }
    })
    await expectThrowWithStatus(404)(() => fallbackHandler(event))
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1' }
    })
    await expectThrowWithStatus(403)(() => fallbackHandler(event))
  })
})

describe('GET /api/manga/:mangaId/fallback-candidates', () => {
  it('returns job candidates from metadata', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } },
      {
        firstResult: {
          status: 'completed',
          metadata: JSON.stringify({
            mangaId: 'manga-1',
            autoLinked: [],
            candidates: [{
              sourceId: 'comick',
              sourceMangaId: 'near-match',
              title: 'Star-Embracing Swordmaster',
              description: 'A swordmaster reborn.',
              descriptionSource: 'detail',
              coverUrl: null,
              score: 0.7,
              titleScore: 0.6,
              descriptionScore: 0.8,
              tier: 'mid',
              reason: 'title similarity 0.60'
            }],
            libraryDescription: 'Library blurb'
          })
        }
      }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' },
      query: { jobId: 'job-1' }
    })

    const result = await fallbackCandidatesHandler(event)

    expect(result.status).toBe('completed')
    expect(result.candidates).toHaveLength(1)
    expect(result.libraryDescription).toBe('Library blurb')
  })
})

describe('POST /api/manga/:mangaId/sources/link', () => {
  it('links a confirmed fallback candidate', async () => {
    mockLinkMangaSource.mockResolvedValueOnce({
      sourceRowId: 'src-row-1',
      syncJobId: 'sync-job-1'
    })

    const db = createMockD1([
      { firstResult: { id: 'manga-1' } }
    ])
    const event = createAdminEvent({
      env: { DB: db, SYNC_QUEUE: createMockQueue() },
      params: { mangaId: 'manga-1' },
      body: { sourceId: 'comick', sourceMangaId: 'near-match' }
    })

    const result = await sourceLinkHandler(event)

    expect(result).toEqual({
      sourceRowId: 'src-row-1',
      syncJobId: 'sync-job-1'
    })
    expect(mockLinkMangaSource).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ SYNC_QUEUE: expect.anything() }),
      {
        mangaId: 'manga-1',
        sourceId: 'comick',
        sourceMangaId: 'near-match'
      }
    )
  })
})

// ─── Modified sync.post (source-agnostic) ────────────────

describe('POST /api/manga/:mangaId/sync (source-agnostic)', () => {
  it('uses primary source row for sync dispatch', async () => {
    const queue = createMockQueue()
    const db = createMockD1([
      // manga exists check: SELECT id
      { firstResult: { id: 'manga-1' } },
      // getPrimarySourceRow: SELECT * full row
      { firstResult: fullSourceRow({ id: 'src-1', source_id: 'comick', source_manga_id: 'ck-789' }) },
      // update sync status
      { runResult: { success: true } }
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: queue },
      params: { mangaId: 'manga-1' }
    })

    const result = await syncHandler(event)

    expect(result.jobId).toMatch(UUID_RE)
    expect(queue._sent[0]).toMatchObject({
      type: 'sync-chapters',
      mangaId: 'manga-1',
      sourceId: 'comick',
      sourceMangaId: 'ck-789'
    })
  })

  it('returns 400 when no primary source exists', async () => {
    const db = createMockD1([
      { firstResult: { id: 'manga-1' } }, // manga exists
      { firstResult: null }, // syncPriority query (none)
      { firstResult: null } // fallback query
    ])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: createMockQueue() },
      params: { mangaId: 'manga-1' }
    })
    await expectThrowWithStatus(400)(() => syncHandler(event))
  })

  it('returns 404 when manga not found', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db, STORAGE: createMockR2(), SYNC_QUEUE: createMockQueue() },
      params: { mangaId: 'nonexistent' }
    })
    await expectThrowWithStatus(404)(() => syncHandler(event))
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1' }
    })
    await expectThrowWithStatus(403)(() => syncHandler(event))
  })
})
