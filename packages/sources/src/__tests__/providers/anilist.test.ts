import { describe, it, expect, vi } from 'vitest'
import { AniListSource, ANILIST_ID_PREFIX } from '../../providers/anilist/index'

// ─── Mock GraphQL responses ────────────────────────────────────────────────

const GRAPHQL_SEARCH_RESPONSE = {
  Page: {
    pageInfo: { total: 1, currentPage: 1, lastPage: 1, perPage: 5, hasNextPage: false },
    media: [
      {
        id: 30276,
        idMal: 30276,
        title: { romaji: 'Pandora Hearts', english: 'Pandora Hearts', native: 'パンドラハーツ', userPreferred: 'Pandora Hearts' },
        description: 'A boy thrown into an abyss.',
        status: 'FINISHED',
        coverImage: { extraLarge: 'https://example.com/cover-xl.jpg', large: 'https://example.com/cover-l.jpg', medium: 'https://example.com/cover-m.jpg', color: '#abc' },
        genres: ['Fantasy', 'Mystery'],
        siteUrl: 'https://anilist.co/manga/30276',
      },
    ],
  },
}

const GRAPHQL_MEDIA_RESPONSE = {
  Media: {
    id: 30276,
    idMal: 30276,
    title: { romaji: 'Pandora Hearts', english: 'Pandora Hearts', native: 'パンドラハーツ', userPreferred: 'Pandora Hearts' },
    description: 'A boy thrown into the Abyss.',
    status: 'FINISHED',
    chapters: 104,
    volumes: 24,
    coverImage: { extraLarge: 'https://example.com/cover-xl.jpg', large: 'https://example.com/cover-l.jpg', medium: 'https://example.com/cover-m.jpg', color: null },
    genres: ['Fantasy', 'Mystery'],
    synonyms: ['Pandora no Hearts'],
    externalLinks: [],
    siteUrl: 'https://anilist.co/manga/30276',
    averageScore: 80,
    meanScore: 82,
    startDate: { year: 2006, month: 5, day: null },
    endDate: { year: 2015, month: 3, day: 18 },
  },
}

/** Mock fetch that returns GraphQL responses for POST requests. */
function createGraphQLMockFetch(
  responses: Record<string, unknown>,
): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : {}
    const query: string = body.query ?? ''

    // Match response by checking which query type it is
    let data: unknown
    if (query.includes('Page(')) {
      data = { data: responses['Page'] ?? GRAPHQL_SEARCH_RESPONSE }
    } else if (query.includes('Media(')) {
      data = { data: responses['Media'] ?? GRAPHQL_MEDIA_RESPONSE }
    } else {
      data = { data: null, errors: [{ message: 'Unknown query' }] }
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as unknown as typeof fetch
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('AniListSource', () => {
  describe('searchManga()', () => {
    it('returns mapped search results', async () => {
      const mockFetch = createGraphQLMockFetch({})
      const source = new AniListSource({ fetch: mockFetch })

      const { data, total } = await source.searchManga('Pandora Hearts', { limit: 5 })

      expect(total).toBe(1)
      expect(data).toHaveLength(1)
      expect(data[0]!.id).toBe(`${ANILIST_ID_PREFIX}30276`)
      expect(data[0]!.title).toBe('Pandora Hearts')
      expect(data[0]!.status).toBe('completed')
      expect(data[0]!.tags).toContain('Fantasy')
    })

    it('picks english title first', async () => {
      const mockFetch = createGraphQLMockFetch({
        Page: {
          Page: {
            pageInfo: { total: 1, currentPage: 1, lastPage: 1, perPage: 5, hasNextPage: false },
            media: [{
              id: 1,
              title: { romaji: 'Romaji', english: 'English Title', native: 'ネイティブ', userPreferred: 'Preferred' },
              description: null,
              status: 'RELEASING',
              coverImage: {},
              genres: [],
              siteUrl: null,
            }],
          },
        },
      })
      const source = new AniListSource({ fetch: mockFetch })

      const { data } = await source.searchManga('test')
      expect(data[0]!.title).toBe('English Title')
    })

    it('maps FINISHED → completed status', async () => {
      const mockFetch = createGraphQLMockFetch({})
      const source = new AniListSource({ fetch: mockFetch })
      const { data } = await source.searchManga('test')
      expect(data[0]!.status).toBe('completed')
    })
  })

  describe('getManga()', () => {
    it('returns manga detail with all fields', async () => {
      const mockFetch = createGraphQLMockFetch({})
      const source = new AniListSource({ fetch: mockFetch })

      const manga = await source.getManga(`${ANILIST_ID_PREFIX}30276`)

      expect(manga.id).toBe(`${ANILIST_ID_PREFIX}30276`)
      expect(manga.title).toBe('Pandora Hearts')
      expect(manga.status).toBe('completed')
      expect(manga.tags).toContain('Fantasy')
    })

    it('accepts raw numeric id without prefix', async () => {
      const mockFetch = createGraphQLMockFetch({})
      const source = new AniListSource({ fetch: mockFetch })

      const manga = await source.getManga('30276')
      expect(manga.id).toContain('30276')
    })

    it('throws NOT_FOUND for invalid id', async () => {
      const source = new AniListSource({ fetch: createGraphQLMockFetch({}) })
      await expect(source.getManga('not-a-number')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    })
  })

  describe('metadata-only behavior', () => {
    it('getMangaChapters throws NOT_FOUND', async () => {
      const source = new AniListSource({ fetch: createGraphQLMockFetch({}) })
      await expect(source.getMangaChapters('123')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    })

    it('getChapterPages throws NOT_FOUND', async () => {
      const source = new AniListSource({ fetch: createGraphQLMockFetch({}) })
      await expect(source.getChapterPages('123')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    })
  })

  describe('error handling', () => {
    it('maps GraphQL errors to UPSTREAM_ERROR', async () => {
      const mockFetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: null,
            errors: [{ message: 'Rate limit exceeded', status: 429 }],
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch

      const source = new AniListSource({ fetch: mockFetch })

      await expect(source.searchManga('test')).rejects.toMatchObject({
        code: 'RATE_LIMITED',
      })
    })
  })
})
