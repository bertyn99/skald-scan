import { describe, expect, it } from 'vitest'

import {
  pageCacheKeysForChapter,
  pageCacheUrlChapter
} from '../utils/offline-cache-keys'

describe('pageCacheUrlChapter', () => {
  it('reads manga and chapter ids from a reader page URL', () => {
    expect(pageCacheUrlChapter('https://reader.local/api/pages/m1/c2/12?w=800')).toEqual({
      mangaId: 'm1',
      chapterId: 'c2'
    })
  })

  it('returns null for unrelated cache keys', () => {
    expect(pageCacheUrlChapter('https://reader.local/api/proxy/api/manga/m1')).toBeNull()
  })
})

describe('pageCacheKeysForChapter', () => {
  it('keeps only page keys for the requested chapter', () => {
    const urls = [
      'https://reader.local/api/pages/m1/c1/1?w=800',
      'https://reader.local/api/pages/m1/c2/1?w=800',
      'https://reader.local/sw.js'
    ]

    expect(pageCacheKeysForChapter(urls, 'm1', 'c1')).toEqual([
      'https://reader.local/api/pages/m1/c1/1?w=800'
    ])
  })
})
