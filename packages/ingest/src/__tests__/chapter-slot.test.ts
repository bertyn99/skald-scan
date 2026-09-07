import { describe, expect, it } from 'vitest'

import { isStaleDownloadSource } from '../utils/chapter-slot.ts'

describe('isStaleDownloadSource', () => {
  it('is stale when the Chapter has moved to another Source', () => {
    expect(isStaleDownloadSource(
      { sourceId: 'mangapill', sourceChapterId: 'pill-4' },
      { sourceId: 'mangadex', sourceChapterId: 'md-4' }
    )).toBe(true)
  })

  it('is current when provenance matches the queue message', () => {
    expect(isStaleDownloadSource(
      { sourceId: 'mangapill', sourceChapterId: 'pill-4' },
      { sourceId: 'mangapill', sourceChapterId: 'pill-4' }
    )).toBe(false)
  })
})
