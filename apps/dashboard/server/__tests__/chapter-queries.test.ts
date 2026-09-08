import { describe, expect, it } from 'vitest'

import { findAvailableSibling } from '../queries/chapters'
import { useDrizzle } from '../utils/drizzle'
import { createMockD1 } from './fixtures'

describe('findAvailableSibling', () => {
  it('returns the Available sibling in the same Chapter slot', async () => {
    const db = useDrizzle(createMockD1([{ firstResult: { id: 'kept', pagesCount: 24 } }]))

    const sibling = await findAvailableSibling(db, {
      mangaId: 'm-1',
      chapterNumber: 6,
      language: 'en',
      excludeChapterId: 'clone'
    })

    expect(sibling).toEqual({ id: 'kept', pagesCount: 24 })
  })

  it('returns null when the Chapter slot has no Available sibling', async () => {
    const db = useDrizzle(createMockD1([{ firstResult: null }]))

    const sibling = await findAvailableSibling(db, {
      mangaId: 'm-1',
      chapterNumber: 6,
      language: 'en',
      excludeChapterId: 'clone'
    })

    expect(sibling).toBeNull()
  })
})
