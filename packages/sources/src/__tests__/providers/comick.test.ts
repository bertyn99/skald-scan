import { describe, it, expect, vi } from 'vitest'
import { ComickSource } from '../../providers/comick/index'

// ─── Mock ComicK API responses ────────────────────────────────────────────

const COMICK_SEARCH_JSON = {
  data: [
    {
      id: 1,
      slug: 'pandora-hearts-rqagi',
      title: 'Pandora Hearts',
      desc: 'A manga about Pandora Hearts',
      status: 2,
      default_thumbnail: 'https://meo.comick.pictures/cover.jpg',
      md_comic_md_genres: [{ md_genres: { name: 'Fantasy' } }, { md_genres: { name: 'Mystery' } }],
    },
  ],
  total: 1,
  limit: 20,
  page: 1,
}

const COMICK_COMIC_HTML = `
<!DOCTYPE html>
<html>
<head><title>Pandora Hearts - ComicK</title></head>
<body>
<script id="comic-data" type="application/json">
{"hid":"abc","slug":"pandora-hearts-rqagi","title":"Pandora Hearts","desc":"A fantasy manga","status":2,"year":2006,"country":"jp","default_thumbnail":"https://meo.comick.pictures/cover.jpg","md_titles":[{"title":"Pandora Hearts"},{"title":"パンドラハーツ"}],"md_comic_md_genres":[{"md_genres":{"name":"Fantasy"}},{"md_genres":{"name":"Mystery"}}]}
</script>
</body>
</html>`

const COMICK_CHAPTERS_JSON = {
  data: [
    { hid: 'ch1-uuid', chap: '1', title: 'Chapter 1', vol: '1', lang: 'en', created_at: '2024-01-01', up_count: 100, down_count: 5, group_name: ['ScanGroup'] },
    { hid: 'ch2-uuid', chap: '2', title: 'Chapter 2', vol: '1', lang: 'en', created_at: '2024-01-08', up_count: 95, down_count: 3, group_name: null },
  ],
  total: 2,
  limit: 100,
  page: 1,
}

const COMICK_PAGES_JSON = {
  chapter: {
    hid: 'ch1-uuid',
    images: [
      { url: 'https://meo.comick.pictures/page1.jpg', page: 1 },
      { url: 'https://meo.comick.pictures/page2.jpg', page: 2 },
    ],
    md_groups: [{ name: 'ScanGroup' }],
  },
}

/** Mock fetch routing by URL pattern. */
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

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html' },
  })
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('ComickSource', () => {
  describe('searchManga()', () => {
    it('returns mapped search results', async () => {
      const mockFetch = createMockFetch({
        '/api/search': () => jsonResponse(COMICK_SEARCH_JSON),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const { data, total } = await source.searchManga('pandora hearts', { limit: 10 })

      expect(total).toBe(1)
      expect(data).toHaveLength(1)
      expect(data[0]!.id).toBe('pandora-hearts-rqagi')
      expect(data[0]!.title).toBe('Pandora Hearts')
      expect(data[0]!.status).toBe('completed')
      expect(data[0]!.tags).toContain('Fantasy')
    })

    it('returns empty for no results', async () => {
      const mockFetch = createMockFetch({
        '/api/search': () => jsonResponse({ data: [], total: 0 }),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const { data } = await source.searchManga('nonexistent')
      expect(data).toHaveLength(0)
    })
  })

  describe('getManga()', () => {
    it('extracts manga from embedded JSON in HTML', async () => {
      const mockFetch = createMockFetch({
        '/comic/': () => htmlResponse(COMICK_COMIC_HTML),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const manga = await source.getManga('pandora-hearts-rqagi')

      expect(manga.id).toBe('pandora-hearts-rqagi')
      expect(manga.title).toBe('Pandora Hearts')
      expect(manga.description).toBe('A fantasy manga')
      expect(manga.status).toBe('completed')
      expect(manga.tags).toContain('Fantasy')
      expect(manga.tags).toContain('Mystery')
    })

    it('throws NOT_FOUND when comic-data script is missing', async () => {
      const mockFetch = createMockFetch({
        '/comic/': () => htmlResponse('<html><body>No data</body></html>'),
      })
      const source = new ComickSource({ fetch: mockFetch })

      await expect(source.getManga('missing-slug')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    })

    it('tolerates md_titles as a lang→title object map', async () => {
      const html = `
<!DOCTYPE html>
<html><body>
<script id="comic-data" type="application/json">
{"hid":"abc","slug":"star-embracing-swordmaster","title":"Star-Embracing Swordmaster","desc":null,"status":1,"year":2023,"country":"kr","default_thumbnail":null,"md_titles":{"en":"Star-Embracing Swordmaster","ko":"별을 품은 검사"},"md_comic_md_genres":[{"md_genres":{"name":"Action"}}]}
</script>
</body></html>`
      const mockFetch = createMockFetch({
        '/comic/': () => htmlResponse(html),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const manga = await source.getManga('star-embracing-swordmaster')

      expect(manga.title).toBe('Star-Embracing Swordmaster')
      expect(manga.translations.titles.ko).toBe('별을 품은 검사')
      expect(manga.translations.altTitles.en).toBeUndefined()
      expect(manga.tags).toContain('Action')
    })

    it('tolerates md_titles as a single { title } object', async () => {
      const html = `
<!DOCTYPE html>
<html><body>
<script id="comic-data" type="application/json">
{"hid":"abc","slug":"solo","title":"Solo","desc":null,"status":1,"year":null,"country":null,"default_thumbnail":null,"md_titles":{"title":"Solo Leveling"},"md_comic_md_genres":null}
</script>
</body></html>`
      const mockFetch = createMockFetch({
        '/comic/': () => htmlResponse(html),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const manga = await source.getManga('solo')

      expect(manga.translations.titles['ja-ro']).toBe('Solo Leveling')
      expect(manga.translations.altTitles.en).toBeUndefined()
    })
  })

  describe('getMangaChapters()', () => {
    it('returns chapters from API', async () => {
      const mockFetch = createMockFetch({
        '/chapter-list': () => jsonResponse(COMICK_CHAPTERS_JSON),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const { data, total } = await source.getMangaChapters('pandora-hearts-rqagi')

      expect(total).toBe(2)
      expect(data).toHaveLength(2)
      expect(data[0]!.chapterNumber).toBe(1)
      expect(data[0]!.language).toBe('en')
      expect(data[0]!.scanlatorId).toBe('ScanGroup')
    })

    it('filters by language', async () => {
      const mockFetch = createMockFetch({
        '/chapter-list': () => jsonResponse({
          data: [
            { hid: 'ch1', chap: '1', title: 'Ch1', vol: null, lang: 'en', created_at: null, up_count: 0, down_count: 0 },
            { hid: 'ch2', chap: '2', title: 'Ch2', vol: null, lang: 'ja', created_at: null, up_count: 0, down_count: 0 },
          ],
          total: 2,
          limit: 100,
          page: 1,
        }),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const { data } = await source.getMangaChapters('test-slug', { language: 'en' })
      expect(data).toHaveLength(1)
      expect(data[0]!.language).toBe('en')
    })
  })

  describe('getChapterPages()', () => {
    it('returns page URLs', async () => {
      const mockFetch = createMockFetch({
        '/api/comics/': () => jsonResponse(COMICK_PAGES_JSON),
      })
      const source = new ComickSource({ fetch: mockFetch })

      const pages = await source.getChapterPages('pandora-hearts-rqagi/ch1-uuid-chapter-1-en')

      expect(pages).toHaveLength(2)
      expect(pages[0]!.url).toContain('page1.jpg')
      expect(pages[1]!.url).toContain('page2.jpg')
    })

    it('throws NOT_FOUND when chapter has no images', async () => {
      const mockFetch = createMockFetch({
        '/api/comics/': () => jsonResponse({ chapter: { hid: 'test', images: [] } }),
      })
      const source = new ComickSource({ fetch: mockFetch })

      await expect(source.getChapterPages('empty-chapter')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    })
  })

  describe('error handling', () => {
    it('maps 429 to RATE_LIMITED', async () => {
      const mockFetch = createMockFetch({
        '/api/search': () => new Response('rate limited', { status: 429 }),
      })
      const source = new ComickSource({ fetch: mockFetch })

      await expect(source.searchManga('test')).rejects.toMatchObject({
        code: 'RATE_LIMITED',
      })
    })

    it('maps network errors to UPSTREAM_ERROR', async () => {
      const mockFetch = vi.fn(async () => {
        throw new TypeError('ECONNREFUSED')
      }) as unknown as typeof fetch
      const source = new ComickSource({ fetch: mockFetch })

      await expect(source.searchManga('test')).rejects.toMatchObject({
        code: 'UPSTREAM_ERROR',
      })
    })
  })
})
