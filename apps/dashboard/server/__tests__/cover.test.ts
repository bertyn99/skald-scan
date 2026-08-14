import { describe, expect, it, vi } from 'vitest'

import externalCoverHandler from '../api/cover/external.get'
import { createAnonymousEvent } from './fixtures'
import {
  buildExternalCoverFetchInit,
  coverFetchHeaders,
  coverUrlWeakEtag,
  EXTERNAL_COVER_LIBRARY_PROXY_CACHE_CONTROL,
  EXTERNAL_COVER_NEGATIVE_CACHE_CONTROL,
  EXTERNAL_COVER_PREVIEW_CACHE_CONTROL,
  externalCoverNegativeResponseHeaders,
  externalCoverResponseHeaders,
  fetchSourcePageImage,
  isAllowedExternalCoverUrl,
  isAllowedExternalMediaUrl,
  isExternalCoverUrl,
  normalizeExternalCoverUrl
} from '../utils/cover'

describe('cover utils', () => {
  it('detects external cover URLs', () => {
    expect(isExternalCoverUrl('https://fmcdn.mangahere.com/cover.jpg')).toBe(true)
    expect(isExternalCoverUrl('/api/manga/abc/cover')).toBe(false)
    expect(isExternalCoverUrl('data:uploaded')).toBe(false)
  })

  it('normalizes protocol-relative and srcset URLs', () => {
    expect(normalizeExternalCoverUrl('//fmcdn.mangahere.com/cover.jpg')).toBe(
      'https://fmcdn.mangahere.com/cover.jpg'
    )
    expect(normalizeExternalCoverUrl('/cover.jpg 1x')).toBe(null)
    expect(normalizeExternalCoverUrl('https://cdn.example.com/a.jpg 2x')).toBe(
      'https://cdn.example.com/a.jpg'
    )
  })

  it('rejects blocked cover hosts', () => {
    expect(isAllowedExternalCoverUrl('http://localhost/cover.jpg')).toBe(false)
    expect(isAllowedExternalCoverUrl('https://fmcdn.mangahere.com/cover.jpg')).toBe(true)
  })

  it('rejects blocked page / localhost media URLs', () => {
    expect(isAllowedExternalMediaUrl('http://localhost/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('http://127.0.0.1/page.jpg')).toBe(false)
    expect(isAllowedExternalMediaUrl('https://cdn.example.com/page.jpg')).toBe(true)
  })

  it('adds MangaHere referer, adult cookie, and browser user-agent', () => {
    const headers = coverFetchHeaders(
      'https://fmcdn.mangahere.com/store/manga/1223/cover.jpg'
    )
    expect(headers.Referer).toBe('https://www.mangahere.cc/')
    expect(headers.Cookie).toBe('isAdult=1')
    expect(headers['User-Agent']).toContain('Mozilla')
  })

  it('adds MangaPill referer for chapter CDN hosts', () => {
    const headers = coverFetchHeaders(
      'https://cdn.readdetectiveconan.com/file/mangap/3399/10010000/1.jpg'
    )
    expect(headers.Referer).toBe('https://mangapill.com/')
    expect(headers['User-Agent']).toContain('Mozilla')
  })

  it('falls back to origin referer for unknown hosts', () => {
    const headers = coverFetchHeaders('https://cdn.example.com/covers/test.jpg')
    expect(headers.Referer).toBe('https://cdn.example.com/')
  })

  it('builds Cloudflare edge cache options for preview and library fetches', () => {
    const preview = buildExternalCoverFetchInit('https://cdn.example.com/cover.jpg', 'preview')
    expect(preview.cf).toMatchObject({
      cacheEverything: true,
      cacheTtl: 86400,
      cacheTtlByStatus: {
        '200-299': 86400,
        '403': 300,
        '404': 300,
        '500-599': 0
      }
    })

    const library = buildExternalCoverFetchInit('https://cdn.example.com/cover.jpg', 'library')
    expect(library.cf).toMatchObject({
      cacheEverything: true,
      cacheTtl: 3600,
      cacheTtlByStatus: {
        '200-299': 3600,
        '403': 300,
        '404': 300,
        '500-599': 0
      }
    })
  })

  it('builds SWR response headers and weak ETags for proxied covers', () => {
    const coverUrl = 'https://cdn.example.com/cover.jpg'
    const etag = coverUrlWeakEtag(coverUrl)

    expect(externalCoverResponseHeaders('image/jpeg', coverUrl, 'preview')).toEqual({
      'Content-Type': 'image/jpeg',
      'Cache-Control': EXTERNAL_COVER_PREVIEW_CACHE_CONTROL,
      'ETag': etag
    })

    expect(externalCoverResponseHeaders('image/jpeg', coverUrl, 'library')).toEqual({
      'Content-Type': 'image/jpeg',
      'Cache-Control': EXTERNAL_COVER_LIBRARY_PROXY_CACHE_CONTROL,
      'ETag': etag
    })

    expect(externalCoverNegativeResponseHeaders()).toEqual({
      'Cache-Control': EXTERNAL_COVER_NEGATIVE_CACHE_CONTROL
    })
  })

  it('fetchSourcePageImage rejects blocked URLs', async () => {
    await expect(fetchSourcePageImage('http://localhost/page.jpg')).rejects.toThrow(
      /Blocked source page URL/
    )
  })
})

describe('GET /api/cover/external', () => {
  it('proxies external cover images with preview cache headers', async () => {
    const fetchMock = vi.fn(async () => new Response('cover-bytes', {
      status: 200,
      headers: { 'Content-Type': 'image/jpeg' }
    }))
    vi.stubGlobal('fetch', fetchMock)

    const event = createAnonymousEvent({
      path: '/api/cover/external',
      query: { url: '//fmcdn.mangahere.com/cover.jpg' }
    })

    const response = await externalCoverHandler(event)
    expect(response).toBeInstanceOf(Response)
    if (response instanceof Response) {
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('cover-bytes')
      expect(response.headers.get('Cache-Control')).toBe(EXTERNAL_COVER_PREVIEW_CACHE_CONTROL)
      expect(response.headers.get('ETag')).toBe(
        coverUrlWeakEtag('https://fmcdn.mangahere.com/cover.jpg')
      )
    }

    expect(fetchMock).toHaveBeenCalledWith(
      'https://fmcdn.mangahere.com/cover.jpg',
      buildExternalCoverFetchInit('https://fmcdn.mangahere.com/cover.jpg', 'preview')
    )

    vi.unstubAllGlobals()
  })

  it('returns a short-lived cached 404 for blocked upstream covers', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)

    const event = createAnonymousEvent({
      path: '/api/cover/external',
      query: { url: 'https://cdn.example.com/missing.jpg' }
    })

    const response = await externalCoverHandler(event)
    expect(response).toBeInstanceOf(Response)
    if (response instanceof Response) {
      expect(response.status).toBe(404)
      expect(response.headers.get('Cache-Control')).toBe(EXTERNAL_COVER_NEGATIVE_CACHE_CONTROL)
    }

    vi.unstubAllGlobals()
  })
})
