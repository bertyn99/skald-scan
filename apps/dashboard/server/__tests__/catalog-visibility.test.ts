import { describe, expect, it, vi } from 'vitest'

import { assertMangaReadable } from '../utils/catalog-visibility'
import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
  expectThrowWithStatus
} from './fixtures'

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
