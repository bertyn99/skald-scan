import { describe, expect, it, vi } from 'vitest'

import { invalidateCatalogListCache, invalidateEngagementCaches } from '../utils/nitro-cache'

import healthHandler from '../api/admin/health.get'
import deleteMangaHandler from '../api/manga/[mangaId].delete'
import inviteHandler from '../api/admin/users/invite.post'
import getProgressHandler from '../api/reading-progress/[mangaId].get'
import putProgressHandler from '../api/reading-progress/index.put'

import syncStatusHandler from '../api/manga/[mangaId]/sync-status.get'
import chapterProgressHandler from '../api/manga/[mangaId]/chapter-progress.get'
import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
  createMockQueue,
  createMockR2,
  createReaderEvent,
  expectThrowWithStatus,
  isCreateError
} from './fixtures'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function getErrorChecks(error: unknown): Record<string, unknown> | undefined {
  if (typeof error === 'object' && error !== null && 'data' in error) {
    const data = (error as { data: unknown }).data
    if (typeof data === 'object' && data !== null && 'checks' in data) {
      return (data as { checks: Record<string, unknown> }).checks
    }
  }
  return undefined
}

// ─── Health endpoint ─────────────────────────────────────

describe('GET /api/admin/health', () => {
  it('returns ok status when all bindings healthy', async () => {
    const db = createMockD1([{ firstResult: { 1: 1 } }])
    const event = createAdminEvent({
      env: {
        DB: db,
        STORAGE: createMockR2(),
        SYNC_QUEUE: createMockQueue(),
        SYNC_DOWNLOAD_QUEUE: createMockQueue()
      }
    })

    const result = await healthHandler(event)

    expect(result.status).toBe('ok')
    expect(result.checks.db).toBe('ok')
    expect(result.checks.storage).toBe('ok')
    expect(result.checks.controlQueue).toBe('ok')
    expect(result.checks.downloadQueue).toBe('ok')
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({})
    await expectThrowWithStatus(403)(() => healthHandler(event))
  })

  it('throws 503 with db error when DB check fails', async () => {
    const db = createMockD1()
    vi.mocked(db.prepare).mockImplementation(() => {
      throw new Error('connection refused')
    })
    const event = createAdminEvent({
      env: {
        DB: db,
        STORAGE: createMockR2(),
        SYNC_QUEUE: createMockQueue(),
        SYNC_DOWNLOAD_QUEUE: createMockQueue()
      }
    })

    try {
      await healthHandler(event)
      expect.fail('should have thrown 503')
    } catch (error) {
      expect(isCreateError(error)).toBe(true)
      if (isCreateError(error)) {
        expect(error.statusCode).toBe(503)
      }
      const checks = getErrorChecks(error)
      expect(checks?.db).toBe('error')
    }
  })
})

// ─── DELETE manga ────────────────────────────────────────

describe('DELETE /api/manga/:mangaId', () => {
  it('soft-deletes manga by setting deletedAt', async () => {
    const db = createMockD1([{ runResult: { success: true } }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' }
    })

    const result = await deleteMangaHandler(event)

    expect(result).toEqual({ deleted: true, mangaId: 'manga-1', chaptersRemoved: 0 })
    expect(invalidateCatalogListCache).toHaveBeenCalled()
    expect(invalidateEngagementCaches).toHaveBeenCalled()
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({ params: { mangaId: 'manga-1' } })
    await expectThrowWithStatus(403)(() => deleteMangaHandler(event))
  })

  it('requires mangaId param', async () => {
    const event = createAdminEvent({})
    await expectThrowWithStatus(400)(() => deleteMangaHandler(event))
  })
})

// ─── Invite endpoint ─────────────────────────────────────

describe('POST /api/admin/users/invite', () => {
  it('generates invite token for valid email', async () => {
    const event = createAdminEvent({
      body: { email: 'test@example.com' }
    })

    const result = await inviteHandler(event)

    expect(result.email).toBe('test@example.com')
    expect(result.token).toMatch(UUID_RE)
    expect(result.signupUrl).toContain(result.token)
    expect(result.expiresAt).toBeGreaterThan(Date.now())
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      body: { email: 'test@example.com' }
    })
    await expectThrowWithStatus(403)(() => inviteHandler(event))
  })

  it('rejects missing email', async () => {
    const event = createAdminEvent({ body: {} })
    await expectThrowWithStatus(400)(() => inviteHandler(event))
  })
})

// ─── Reading-progress GET (data leak fix) ────────────────

describe('GET /api/reading-progress/:mangaId', () => {
  it('returns only current user progress entries', async () => {
    const capturedBindings: unknown[][] = []
    const db = createMockD1([{
      onBind: (args) => { capturedBindings.push(args) },
      allResult: {
        results: [
          { id: 'p1', chapterId: 'c1', lastPageRead: 5, read: 0, lastReadAt: 1000, scrollPosition: 0.5, updatedAt: 1000 },
          { id: 'p2', chapterId: 'c2', lastPageRead: 3, read: 1, lastReadAt: 2000, scrollPosition: 0.8, updatedAt: 2000 }
        ]
      }
    }])
    const event = createAdminEvent({
      auth: { userId: 'user-test', role: 'admin' },
      env: { DB: db },
      params: { mangaId: 'm1' }
    })

    const result = await getProgressHandler(event)

    expect(result.progress).toHaveLength(2)
    expect(result.progress[0]).toMatchObject({
      id: 'p1',
      chapterId: 'c1',
      lastPageRead: 5,
      read: false,
      lastReadAt: new Date(1000)
    })
    expect(result.progress[1]).toMatchObject({
      id: 'p2',
      chapterId: 'c2',
      read: true
    })
    expect(capturedBindings[0]).toContain('user-test')
  })
})

// ─── Reading-progress PUT (merge logic) ──────────────────

describe('PUT /api/reading-progress', () => {
  it('upserts progress for new chapter', async () => {
    const db = createMockD1([
      { firstResult: { id: 'c1' } },
      { firstResult: null },
      { allResult: { results: [{ updatedAt: 1234567890 }] } }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      body: { mangaId: 'm1', chapterId: 'c1', lastPageRead: 5, updatedAt: Date.now() }
    })

    const result = await putProgressHandler(event)

    expect(result).toEqual({ success: true, updatedAt: new Date(1234567890) })
  })

  it('throws 409 when server data is newer', async () => {
    const db = createMockD1([
      { firstResult: { id: 'c1' } },
      { firstResult: { chapterId: 'c1', lastPageRead: 10, scrollPosition: 0.5, deviceLabel: 'web', updatedAt: Date.now() } }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      body: {
        mangaId: 'm1',
        chapterId: 'c1',
        lastPageRead: 3,
        updatedAt: 1
      }
    })

    await expectThrowWithStatus(409)(() => putProgressHandler(event))
  })

  it('missing updatedAt uses epoch so existing server rows win', async () => {
    const db = createMockD1([
      { firstResult: { id: 'c1' } },
      { firstResult: { chapterId: 'c1', lastPageRead: 10, scrollPosition: 0.5, deviceLabel: 'web', updatedAt: Date.now() } }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      body: {
        mangaId: 'm1',
        chapterId: 'c1',
        lastPageRead: 3
      }
    })

    await expectThrowWithStatus(409)(() => putProgressHandler(event))
  })

  it('rejects chapter that does not belong to manga', async () => {
    const db = createMockD1([
      { firstResult: null }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      body: {
        mangaId: 'm1',
        chapterId: 'c-other',
        lastPageRead: 3,
        updatedAt: Date.now()
      }
    })

    await expectThrowWithStatus(400)(() => putProgressHandler(event))
  })

  it('requires authentication', async () => {
    const event = createAnonymousEvent({
      body: { mangaId: 'm1', chapterId: 'c1', lastPageRead: 5 }
    })
    await expectThrowWithStatus(401)(() => putProgressHandler(event))
  })
})

// ─── Sync-status endpoint ──────────────────────────────────

describe('GET /api/manga/:mangaId/sync-status', () => {
  it('returns sync row for manga with sync data', async () => {
    const db = createMockD1([
      {
        firstResult: {
          id: 'sync-1',
          manga_id: 'manga-1',
          source_id: 'mangadex',
          source_manga_id: 'md-1',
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
          updated_at: 2000
        }
      },
      {
        allResult: {
          results: [
            { status: 'available', count: 10 },
            { status: 'processing', count: 2 },
            { status: 'unavailable', count: 1 }
          ]
        }
      },
      { firstResult: { count: 1 } }
    ])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' }
    })

    const result = await syncStatusHandler(event)

    expect(result).toMatchObject({
      syncStatus: 'idle',
      remoteChapterCount: 42,
      autoSyncEnabled: true,
      languages: '["en","fr"]',
      chapterSummary: {
        available: 10,
        pending: 0,
        processing: 2,
        unavailable: 1,
        stuckProcessing: 1,
        total: 13
      }
    })
  })

  it('returns 404 for manga without sync data', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-404' }
    })
    await expectThrowWithStatus(404)(() => syncStatusHandler(event))
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1' }
    })
    await expectThrowWithStatus(403)(() => syncStatusHandler(event))
  })

  it('requires authentication', async () => {
    const event = createAnonymousEvent({
      params: { mangaId: 'manga-1' }
    })
    await expectThrowWithStatus(401)(() => syncStatusHandler(event))
  })
})

describe('GET /api/manga/:mangaId/chapter-progress', () => {
  it('returns status for selected chapters', async () => {
    const db = createMockD1([{
      allResult: {
        results: [{
          id: 'ch-1',
          chapter_number: 4,
          language: 'en',
          status: 'processing',
          source_id: 'weebcentral',
          source_chapter_id: 'wc-4',
          pages_count: 0
        }]
      }
    }])
    const event = createAdminEvent({
      env: { DB: db },
      params: { mangaId: 'manga-1' },
      query: { ids: 'ch-1' }
    })

    const result = await chapterProgressHandler(event)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      id: 'ch-1',
      status: 'processing'
    })
  })

  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { mangaId: 'manga-1' },
      query: { ids: 'ch-1' }
    })
    await expectThrowWithStatus(403)(() => chapterProgressHandler(event))
  })
})

