import { describe, expect, it } from 'vitest'

import { useDrizzle } from '../utils/drizzle'
import {
  assertEngageableManga,
  assertMangaReadable,
  catalogLayerFilters
} from '../utils/catalog-visibility'
import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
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
