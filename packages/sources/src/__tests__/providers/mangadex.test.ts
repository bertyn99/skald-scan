import { describe, it, expect, vi } from 'vitest'
import { MangaDexSource } from '../../providers/mangadex/index'
import type { MangaDexSearchResponse, MangaDexManga, MangaDexAtHomeResponse } from '../../providers/mangadex/types'

// ─── Mock MangaDex API responses ──────────────────────────────────────────

const mockManga: MangaDexManga = {
  id: 'manga-uuid-1',
  type: 'manga',
  attributes: {
    title: { en: 'Pandora Hearts' },
    description: { en: 'A manga about Pandora Hearts' },
    status: 'completed',
    contentRating: 'safe',
    tags: [
      { id: 'tag-1', type: 'tag', attributes: { name: { en: 'Fantasy' }, description: {}, group: 'genre', version: 1 }, relationships: [] },
    ],
  },
  relationships: [
    { id: 'cover-1', type: 'cover_art', attributes: { fileName: 'cover.jpg' } },
  ],
}

const mockSearchResponse: MangaDexSearchResponse<MangaDexManga> = {
  result: 'ok',
  response: 'collection',
  data: [mockManga],
  total: 1,
  limit: 10,
  offset: 0,
}

const mockAtHomeResponse: MangaDexAtHomeResponse = {
  result: 'ok',
  baseUrl: 'https://uploads.mangadex.org',
  chapter: {
    hash: 'abc123',
    data: ['page1.jpg', 'page2.jpg'],
    dataSaver: ['page1-compressed.jpg', 'page2-compressed.jpg'],
  },
}

/** Create a mock fetch that routes by URL pattern. */
function createMockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [pattern, handler] of Object.entries(routes)) {
      if (url.includes(pattern)) return handler(url)
    }
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('MangaDexSource', () => {
  describe('searchManga()', () => {
    it('returns mapped search results', async () => {
      const mockFetch = createMockFetch({
        '/manga': () => jsonResponse(mockSearchResponse),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      const { data, total } = await source.searchManga('Pandora Hearts', { limit: 5 })

      expect(total).toBe(1)
      expect(data).toHaveLength(1)
      expect(data[0]!.id).toBe('manga-uuid-1')
      expect(data[0]!.title).toBe('Pandora Hearts')
      expect(data[0]!.status).toBe('completed')
    })

    it('returns empty array for no results', async () => {
      const mockFetch = createMockFetch({
        '/manga': () => jsonResponse({ result: 'ok', response: 'collection', data: [], total: 0, limit: 10, offset: 0 }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      const { data, total } = await source.searchManga('nonexistent')
      expect(data).toHaveLength(0)
      expect(total).toBe(0)
    })
  })

  describe('getManga()', () => {
    it('returns manga detail with cover URL', async () => {
      const mockFetch = createMockFetch({
        '/manga/manga-uuid-1': () => jsonResponse({ result: 'ok', response: 'entity', data: mockManga }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      const manga = await source.getManga('manga-uuid-1')

      expect(manga.id).toBe('manga-uuid-1')
      expect(manga.title).toBe('Pandora Hearts')
      expect(manga.status).toBe('completed')
      expect(manga.tags).toContain('Fantasy')
    })
  })

  describe('getMangaChapters()', () => {
    it('returns chapters from manga feed', async () => {
      const mockChapter = {
        id: 'chapter-1',
        type: 'chapter',
        attributes: {
          title: 'Chapter 1',
          chapter: '1',
          volume: '1',
          pages: 45,
          translatedLanguage: 'en',
          externalUrl: null,
        },
        relationships: [],
      }
      const mockFetch = createMockFetch({
        '/manga/': () => jsonResponse({
          result: 'ok',
          response: 'collection',
          data: [mockChapter],
          total: 1,
          limit: 100,
          offset: 0,
        }),
        '/manga/manga-uuid-1': () => jsonResponse({ result: 'ok', response: 'entity', data: mockManga }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      // getMangaChapters first searches, then fetches chapters
      const { data, total } = await source.getMangaChapters('manga-uuid-1', {
        language: 'en',
      })

      expect(total).toBeGreaterThanOrEqual(1)
      expect(data.length).toBeGreaterThanOrEqual(1)
      expect(data[0]!.language).toBe('en')
    })

    it('marks Tapas-hosted chapters with no MangaDex pages as unavailable', async () => {
      const mockChapter = {
        id: 'f81950c6-8cd8-4941-9c87-1102db9a039d',
        type: 'chapter',
        attributes: {
          title: 'The End of the Tunnel',
          chapter: '1',
          volume: '1',
          pages: 0,
          translatedLanguage: 'en',
          externalUrl: 'https://tapas.io/episode/1123711',
          isUnavailable: false,
        },
        relationships: [],
      }
      const mockFetch = createMockFetch({
        '/manga/': () => jsonResponse({
          result: 'ok',
          response: 'collection',
          data: [mockChapter],
          total: 1,
          limit: 100,
          offset: 0,
        }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      const { data } = await source.getMangaChapters('manga-uuid-1', { language: 'en' })

      expect(data).toHaveLength(1)
      expect(data[0]!.isUnavailable).toBe(true)
      expect(data[0]!.externalUrl).toBe('https://tapas.io/episode/1123711')
      expect(data[0]!.pagesCount).toBe(0)
    })

    it('keeps hosted chapters available even when MangaDex also lists an external URL', async () => {
      const mockChapter = {
        id: 'chapter-hosted',
        type: 'chapter',
        attributes: {
          title: 'Chapter 1',
          chapter: '1',
          pages: 18,
          translatedLanguage: 'en',
          externalUrl: 'https://tapas.io/episode/1123711',
          isUnavailable: false,
        },
        relationships: [],
      }
      const mockFetch = createMockFetch({
        '/manga/': () => jsonResponse({
          result: 'ok',
          response: 'collection',
          data: [mockChapter],
          total: 1,
          limit: 100,
          offset: 0,
        }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      const { data } = await source.getMangaChapters('manga-uuid-1', { language: 'en' })

      expect(data[0]!.isUnavailable).toBe(false)
      expect(data[0]!.pagesCount).toBe(18)
    })
  })

  describe('getChapterPages()', () => {
    it('returns page URLs from at-home server', async () => {
      const mockFetch = createMockFetch({
        '/at-home/': () => jsonResponse(mockAtHomeResponse),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      const pages = await source.getChapterPages('chapter-uuid-1')

      expect(pages).toHaveLength(2)
      expect(pages[0]!.url).toContain('uploads.mangadex.org')
      expect(pages[0]!.url).toContain('abc123')
      expect(pages[0]!.url).toContain('page1.jpg')
      expect(pages[0]!.dataSaverUrl).toContain('/data-saver/')
      expect(pages[0]!.dataSaverUrl).toContain('page1-compressed.jpg')
    })

    it('throws NOT_FOUND when at-home returns an empty hash and no files', async () => {
      const mockFetch = createMockFetch({
        '/at-home/': () => jsonResponse({
          result: 'ok',
          baseUrl: 'https://cmdxd98sb0x3yprd.mangadex.network',
          chapter: { hash: '', data: [], dataSaver: [] },
        }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      await expect(
        source.getChapterPages('f81950c6-8cd8-4941-9c87-1102db9a039d'),
      ).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: expect.stringContaining('no hosted pages'),
      })
    })

    it('throws UPSTREAM_ERROR when at-home lists files without a data hash', async () => {
      const mockFetch = createMockFetch({
        '/at-home/': () => jsonResponse({
          result: 'ok',
          baseUrl: 'https://uploads.mangadex.org',
          chapter: { hash: '', data: ['page1.jpg'], dataSaver: ['page1.jpg'] },
        }),
      })
      const source = new MangaDexSource({ fetch: mockFetch })

      await expect(source.getChapterPages('chapter-uuid-1')).rejects.toMatchObject({
        code: 'UPSTREAM_ERROR',
        message: expect.stringContaining('missing data hash'),
      })
    })
  })

  describe('error handling', () => {
    it('throws on 500 after retries', async () => {
      const mockFetch = vi.fn(async () => new Response('Server error', { status: 500 })) as unknown as typeof fetch
      const source = new MangaDexSource({ fetch: mockFetch, maxRetries: 1 })

      await expect(source.getManga('test-id')).rejects.toThrow()
    })

    it('retries on 429 then succeeds', async () => {
      let callCount = 0
      const mockFetch = vi.fn(async () => {
        callCount++
        if (callCount === 1) {
          return new Response('Rate limited', {
            status: 429,
            headers: { 'X-RateLimit-Retry-After': '1' },
          })
        }
        return jsonResponse({ result: 'ok', response: 'entity', data: mockManga })
      }) as unknown as typeof fetch

      const source = new MangaDexSource({
        fetch: mockFetch,
        maxRetries: 2,
        baseBackoffMs: 10,
        jitterMs: 5,
      })

      const manga = await source.getManga('manga-uuid-1')
      expect(manga.id).toBe('manga-uuid-1')
      // 1) 429 manga, 2) success manga, 3) statistics (best-effort seed)
      expect(callCount).toBe(3)
    })
  })
})
