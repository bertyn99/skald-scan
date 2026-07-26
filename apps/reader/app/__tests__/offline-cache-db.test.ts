import { describe, expect, it } from 'vitest'
import {
  formatCacheSize,
  groupCachedChapters,
  type ChapterCacheMeta
} from '~/utils/offline-cache-db'

function meta(partial: Partial<ChapterCacheMeta> & Pick<ChapterCacheMeta, 'chapterId' | 'mangaId'>): ChapterCacheMeta {
  return {
    pageUrls: [],
    size: 1024,
    cachedAt: Date.now(),
    ...partial
  }
}

describe('groupCachedChapters', () => {
  it('groups chapters by manga and sorts by chapter number', () => {
    const groups = groupCachedChapters([
      meta({ chapterId: 'c2', mangaId: 'm1', mangaTitle: 'Alpha', chapterNumber: 2, cachedAt: 20 }),
      meta({ chapterId: 'c1', mangaId: 'm1', mangaTitle: 'Alpha', chapterNumber: 1, cachedAt: 10 }),
      meta({ chapterId: 'c3', mangaId: 'm2', mangaTitle: 'Beta', chapterNumber: 1, cachedAt: 30 })
    ])

    expect(groups).toHaveLength(2)
    expect(groups[0]?.mangaId).toBe('m2')
    expect(groups[1]?.mangaId).toBe('m1')
    expect(groups[1]?.chapters.map(c => c.chapterId)).toEqual(['c1', 'c2'])
    expect(groups[1]?.totalSize).toBe(2048)
  })

  it('uses fallback title when manga title is missing', () => {
    const groups = groupCachedChapters([
      meta({ chapterId: 'c1', mangaId: 'm1' })
    ])

    expect(groups[0]?.mangaTitle).toBe('Unknown manga')
  })
})

describe('formatCacheSize', () => {
  it('formats bytes, kilobytes, and megabytes', () => {
    expect(formatCacheSize(512)).toBe('512 B')
    expect(formatCacheSize(2048)).toBe('2.0 KB')
    expect(formatCacheSize(2 * 1024 * 1024)).toBe('2.0 MB')
  })
})
