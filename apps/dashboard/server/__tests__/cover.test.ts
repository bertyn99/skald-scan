import { describe, expect, it } from 'vitest'

import { coverFetchHeaders, isExternalCoverUrl } from '../utils/cover'

describe('cover utils', () => {
  it('detects external cover URLs', () => {
    expect(isExternalCoverUrl('https://fmcdn.mangahere.com/cover.jpg')).toBe(true)
    expect(isExternalCoverUrl('/api/manga/abc/cover')).toBe(false)
    expect(isExternalCoverUrl('data:uploaded')).toBe(false)
  })

  it('adds MangaHere referer and adult cookie', () => {
    const headers = coverFetchHeaders(
      'https://fmcdn.mangahere.com/store/manga/1223/cover.jpg'
    )
    expect(headers.Referer).toBe('https://www.mangahere.cc/')
    expect(headers.Cookie).toBe('isAdult=1')
  })

  it('falls back to origin referer for unknown hosts', () => {
    const headers = coverFetchHeaders('https://cdn.example.com/covers/test.jpg')
    expect(headers.Referer).toBe('https://cdn.example.com/')
  })
})
