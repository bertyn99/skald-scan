import { describe, expect, it } from 'vitest'

import collectionsGetHandler from '../api/collections/index.get'
import collectionsPostHandler from '../api/collections/index.post'
import collectionGetHandler from '../api/collections/[id].get'
import collectionMangaPostHandler from '../api/collections/[id]/manga/[mangaId].post'
import collectionMangaDeleteHandler from '../api/collections/[id]/manga/[mangaId].delete'

import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

// ─── GET /api/collections ───────────────────────────────

describe('GET /api/collections', () => {
  it('returns the authenticated user\'s collections', async () => {
    const db = createMockD1([{
      allResult: {
        results: [
          { id: 'col-1', name: 'Reading List', description: 'Best manga', created_at: 1700000000 },
          { id: 'col-2', name: 'Reading', description: null, created_at: 1700000001 }
        ]
      }
    }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db }
    })

    const result = await collectionsGetHandler(event)

    expect(result.collections).toHaveLength(2)
    expect(result.collections[0].id).toBe('col-1')
    expect(result.collections[1].name).toBe('Reading')
  })

  it('returns empty list when user has no collections', async () => {
    const db = createMockD1([{ allResult: { results: [] } }])
    const event = createReaderEvent({ env: { DB: db } })

    const result = await collectionsGetHandler(event)

    expect(result.collections).toEqual([])
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({})
    await expectThrowWithStatus(401)(() => collectionsGetHandler(event))
  })
})

// ─── POST /api/collections ──────────────────────────────

describe('POST /api/collections', () => {
  it('creates a collection with valid name', async () => {
    const db = createMockD1([{ runResult: { success: true } }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      body: { name: 'My New Collection', description: 'A test collection' }
    })

    const result = await collectionsPostHandler(event)

    expect(result.item.name).toBe('My New Collection')
    expect(result.item.id).toMatch(/^[0-9a-f-]+$/)
  })

  it('rejects missing name with 400', async () => {
    const event = createReaderEvent({ body: { description: 'no name' } })
    await expectThrowWithStatus(400)(() => collectionsPostHandler(event))
  })

  it('rejects empty/whitespace name with 400', async () => {
    const event = createReaderEvent({ body: { name: '   ' } })
    await expectThrowWithStatus(400)(() => collectionsPostHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({ body: { name: 'Test' } })
    await expectThrowWithStatus(401)(() => collectionsPostHandler(event))
  })
})

// ─── GET /api/collections/:id ───────────────────────────

describe('GET /api/collections/:id', () => {
  it('returns manga in a collection owned by the user', async () => {
    const db = createMockD1([
      { firstResult: { id: 'col-1' } },           // ownership check
      { allResult: { results: [{ id: 'm-1', title: 'Manga A', cover_url: null, status: 'ongoing' }] } }  // manga query
    ])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { id: 'col-1' }
    })

    const result = await collectionGetHandler(event)

    expect(result.manga).toHaveLength(1)
    expect(result.manga[0].title).toBe('Manga A')
  })

  it('returns 404 for collection owned by another user (IDOR protection)', async () => {
    const db = createMockD1([{ firstResult: null }])  // ownership check fails
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { id: 'col-other-user' }
    })

    await expectThrowWithStatus(404)(() => collectionGetHandler(event))
  })

  it('rejects missing id param with 400', async () => {
    const event = createReaderEvent({})
    await expectThrowWithStatus(400)(() => collectionGetHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({ params: { id: 'col-1' } })
    await expectThrowWithStatus(401)(() => collectionGetHandler(event))
  })
})

// ─── POST /api/collections/:id/manga/:mangaId ───────────

describe('POST /api/collections/:id/manga/:mangaId', () => {
  it('adds manga to a collection owned by the user', async () => {
    const db = createMockD1([
      { firstResult: { id: 'col-1' } },  // ownership check
      { runResult: { success: true } }   // insert
    ])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { id: 'col-1', mangaId: 'manga-1' }
    })

    const result = await collectionMangaPostHandler(event)

    expect(result.added).toBe(true)
  })

  it('returns 404 for collection owned by another user', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { id: 'col-other', mangaId: 'manga-1' }
    })

    await expectThrowWithStatus(404)(() => collectionMangaPostHandler(event))
  })

  it('rejects missing params with 400', async () => {
    const event = createReaderEvent({ params: { id: 'col-1' } })
    await expectThrowWithStatus(400)(() => collectionMangaPostHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({ params: { id: 'col-1', mangaId: 'm-1' } })
    await expectThrowWithStatus(401)(() => collectionMangaPostHandler(event))
  })
})

// ─── DELETE /api/collections/:id/manga/:mangaId ─────────

describe('DELETE /api/collections/:id/manga/:mangaId', () => {
  it('removes manga from a collection owned by the user', async () => {
    const db = createMockD1([
      { firstResult: { id: 'col-1' } },  // ownership check
      { runResult: { success: true } }   // delete
    ])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { id: 'col-1', mangaId: 'manga-1' }
    })

    const result = await collectionMangaDeleteHandler(event)

    expect(result.removed).toBe(true)
  })

  it('returns 404 for collection owned by another user', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { id: 'col-other', mangaId: 'manga-1' }
    })

    await expectThrowWithStatus(404)(() => collectionMangaDeleteHandler(event))
  })

  it('rejects missing params with 400', async () => {
    const event = createReaderEvent({ params: { mangaId: 'm-1' } })
    await expectThrowWithStatus(400)(() => collectionMangaDeleteHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({ params: { id: 'col-1', mangaId: 'm-1' } })
    await expectThrowWithStatus(401)(() => collectionMangaDeleteHandler(event))
  })
})
