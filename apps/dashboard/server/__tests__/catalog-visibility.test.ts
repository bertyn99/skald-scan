import { describe, expect, it } from 'vitest'

import { useDrizzle } from '../utils/drizzle'
import {
  assertChapterReadable,
  assertEngageableManga,
  assertMangaReadable,
  catalogLayerFilters,
  chapterLayerFilters,
  chapterVisibilityFilters
} from '../utils/catalog-visibility'
import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

describe('catalogLayerFilters', () => {
  it('shares Guest Catalog gates with Member engagement', () => {
    expect(catalogLayerFilters('admin')).toHaveLength(1)
    expect(catalogLayerFilters('guestCatalog')).toHaveLength(5)
    expect(catalogLayerFilters('memberEngage')).toHaveLength(5)
    expect(catalogLayerFilters('guestCatalog', { confidence: true })).toHaveLength(6)
    expect(catalogLayerFilters('memberEngage', { confidence: true })).toHaveLength(5)
  })
})

describe('chapterLayerFilters', () => {
  it('restricts Guest and Member to Available and leaves Admin unfiltered', () => {
    expect(chapterLayerFilters('admin')).toEqual([])
    expect(chapterLayerFilters('guestCatalog')).toHaveLength(1)
    expect(chapterLayerFilters('memberEngage')).toHaveLength(1)
    expect(chapterVisibilityFilters(false)).toHaveLength(1)
    expect(chapterVisibilityFilters(true)).toEqual([])
  })
})

describe('assertMangaReadable', () => {
  it('allows admin to read unpublished manga', async () => {
    const db = createMockD1([{ firstResult: { id: 'm1' } }])
    const event = createAdminEvent({ env: { DB: db } })

    await expect(assertMangaReadable(event, 'm1')).resolves.toBeUndefined()
  })

  it('returns 404 for guests when manga is not in public catalog', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAnonymousEvent({ env: { DB: db } })

    await expectThrowWithStatus(404)(() => assertMangaReadable(event, 'unpublished-id'))
  })
})

describe('assertChapterReadable', () => {
  it('allows guests to read an Available Chapter', async () => {
    const db = createMockD1([{ firstResult: { id: 'c1' } }])
    const event = createAnonymousEvent({ env: { DB: db } })

    await expect(assertChapterReadable(event, 'm1', 'c1')).resolves.toBeUndefined()
  })

  it('allows Members to read an Available Chapter', async () => {
    const db = createMockD1([{ firstResult: { id: 'c1' } }])
    const event = createReaderEvent({ env: { DB: db } })

    await expect(assertChapterReadable(event, 'm1', 'c1')).resolves.toBeUndefined()
  })

  it('returns 404 for guests when the Chapter is not Available', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createAnonymousEvent({ env: { DB: db } })

    await expectThrowWithStatus(404)(() => assertChapterReadable(event, 'm1', 'pending-1'))
  })

  it('allows admin to read a Chapter that is not Available', async () => {
    const db = createMockD1([{ firstResult: { id: 'pending-1' } }])
    const event = createAdminEvent({ env: { DB: db } })

    await expect(assertChapterReadable(event, 'm1', 'pending-1')).resolves.toBeUndefined()
  })
})

describe('assertEngageableManga', () => {
  it('allows Member Like/Library when the Manga is Guest-visible', async () => {
    const db = useDrizzle(createMockD1([{ firstResult: { id: 'm1' } }]))
    await expect(assertEngageableManga(db, 'm1')).resolves.toBeUndefined()
  })

  it('returns 404 when the Manga is hidden from the Catalog', async () => {
    const db = useDrizzle(createMockD1([{ firstResult: null }]))
    await expectThrowWithStatus(404)(() => assertEngageableManga(db, 'hidden-1'))
  })
})
