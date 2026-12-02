import { describe, expect, it } from 'vitest'

import {
  isAllowedExternalCoverUrl,
  isAllowedExternalMediaUrl,
  isExternalHttpUrl,
  normalizeExternalMediaUrl
} from '../utils/media-ssrf'

describe('media SSRF allowlist', () => {
  it('detects external HTTP URLs', () => {
    expect(isExternalHttpUrl('https://fmcdn.mangahere.com/cover.jpg')).toBe(true)
    expect(isExternalHttpUrl('/api/manga/abc/cover')).toBe(false)
    expect(isExternalHttpUrl('data:uploaded')).toBe(false)
  })

  it('normalizes protocol-relative and srcset URLs', () => {
    expect(normalizeExternalMediaUrl('//fmcdn.mangahere.com/cover.jpg')).toBe(
      'https://fmcdn.mangahere.com/cover.jpg'
    )
    expect(normalizeExternalMediaUrl('/cover.jpg 1x')).toBe(null)
    expect(normalizeExternalMediaUrl('https://cdn.example.com/a.jpg 2x')).toBe(
      'https://cdn.example.com/a.jpg'
    )
  })

  it('rejects blocked cover hosts', () => {
    expect(isAllowedExternalCoverUrl('http://localhost/cover.jpg')).toBe(false)
    expect(isAllowedExternalCoverUrl('https://fmcdn.mangahere.com/cover.jpg')).toBe(true)
  })

  it('rejects blocked page / localhost media URLs', () => {
    expect(isAllowedExternalMediaUrl('http://localhost/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://localhost./page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://sub.localhost/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://127.0.0.1/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://[fd00::1]/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://192.0.2.1/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://198.18.0.1/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://203.0.113.1/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('https://cdn.example.com/page.jpg')).toBe(true)
  })
})
