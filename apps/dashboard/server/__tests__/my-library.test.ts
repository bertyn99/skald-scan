import { beforeEach, describe, expect, it, vi } from 'vitest'

import myLibraryGetHandler from '../api/my-library/index.get'
import myLibraryStatusGetHandler from '../api/my-library/[mangaId].get'
import myLibraryPostHandler from '../api/my-library/[mangaId].post'
import myLibraryDeleteHandler from '../api/my-library/[mangaId].delete'

import {
  createAnonymousEvent,
  createMockD1,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

describe('my-library API', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(
      '00000000-0000-4000-8000-000000000099' as `${string}-${string}-${string}-${string}-${string}`
    )
  })

  it('requires authentication for list', async () => {
    const event = createAnonymousEvent({ env: { DB: createMockD1() } })
    await expectThrowWithStatus(401)(() => myLibraryGetHandler(event))
  })

  it('creates library collection and returns empty list', async () => {
    const db = createMockD1([
      { firstResult: null },
      { runResult: { success: true } },
      { allResult: { results: [] } }
    ])

    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      env: { DB: db }
    })

    const result = await myLibraryGetHandler(event)
    expect(result.manga).toEqual([])
    expect(result.total).toBe(0)
  })

  it('reports saved status', async () => {
    const db = createMockD1([
      { firstResult: { id: 'col-fav' } },
      { firstResult: { manga_id: 'm1' } }
    ])

    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      env: { DB: db },
      params: { mangaId: 'm1' }
    })

    await expect(myLibraryStatusGetHandler(event)).resolves.toEqual({ saved: true })
  })

  it('adds manga to library collection', async () => {
    const db = createMockD1([
      { firstResult: { id: 'm1' } },
      { firstResult: null },
      { runResult: { success: true } },
      { runResult: { success: true } }
    ])

    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      env: { DB: db },
      params: { mangaId: 'm1' }
    })

    await expect(myLibraryPostHandler(event)).resolves.toEqual({ saved: true })
  })

  it('rejects Library add when the Manga is not Guest-visible', async () => {
    const db = createMockD1([
      { firstResult: null }
    ])

    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      env: { DB: db },
      params: { mangaId: 'hidden-1' }
    })

    await expectThrowWithStatus(404)(() => myLibraryPostHandler(event))
  })

  it('removes manga from library collection', async () => {
    const db = createMockD1([
      { firstResult: { id: 'col-fav' } },
      { runResult: { success: true } }
    ])

    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      env: { DB: db },
      params: { mangaId: 'm1' }
    })

    await expect(myLibraryDeleteHandler(event)).resolves.toEqual({ saved: false })
  })
})
