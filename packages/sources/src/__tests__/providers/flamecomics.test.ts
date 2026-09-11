import { describe, it, expect, vi } from 'vitest'
import { FlameComicsSource } from '../../providers/flamecomics/index'
import { MangaStatus } from '../../constants'

// ─── Mock FlameComics data ──────────────────────────────────────────────────

/** GET /api/series?page=1 — full catalogue listing. */
const SERIES_LIST_JSON = [
  { id: 1, label: 'Pandora Hearts', status: 1, image: 'covers/pandora.jpg', chapter_count: 24 },
  { id: 2, label: 'Return of the Mount Hua Sect', status: 2, image: 'covers/hua.jpg', chapter_count: 100 },
  { id: 3, label: 'Solo Leveling', status: 3, image: 'covers/solo.jpg', chapter_count: 179 },
  { id: 4, label: 'Axed Series', status: 4, image: '', chapter_count: 3 }
]

/** GET /series/1 — HTML page with embedded JSON-LD metadata. */
const SERIES_DETAIL_HTML = `<html><head>
<script type="application/ld+json">{
  "@context": "https://schema.org",
  "@type": "BookSeries",
  "name": "Pandora Hearts",
  "description": "Oz Vessalius heir to one of the duke houses discovers a world of mystery.",
  "image": "covers/pandora.jpg",
  "genre": ["Fantasy", "Mystery", "Adventure"],
  "author": { "@type": "Person", "name": "Jun Mochizuki" },
  "illustrator": { "@type": "Person", "name": "Jun Mochizuki" },
  "alternativeHeadline": ["\u30d1\u30f3\u30c9\u30e9\u30cf\u30fc\u30c4", "Pandora no Hearts"]
}</script>
</head><body><div>series page</div></body></html>`

/** GET /api/series/chapter/list?series_id=1 — chapter listing. */
const CHAPTERS_JSON = {
  chapters: [
    { token: 'ch-002-abc', title: 'Chapter 2', chapter: '2', series_id: 1, cover: null, release_date: '2024-01-08T00:00:00Z', edit_time: 'v1704761472' },
    { token: 'ch-001-xyz', title: 'Chapter 1', chapter: '1', series_id: 1, cover: null, release_date: '2024-01-01T00:00:00Z', edit_time: 'v1704067200' },
    { token: 'ch-000-5bc', title: 'Prologue', chapter: '0.5', series_id: 1, cover: null, release_date: '2023-12-25T00:00:00Z', edit_time: 'v1703548800' }
  ]
}

/** GET /series/1/ch-001-xyz — chapter HTML page with __NEXT_DATA__ images block. */
const CHAPTER_PAGE_HTML = `<html><head>
<script id="__NEXT_DATA__" type="application/json">{
  "props": {
    "pageProps": {
      "chapter": {
        "edit_time": "v1704067200",
        "images": {
          "1": { "image": "1.jpg", "name": "01.webp", "width": 800, "height": 1200 },
          "2": { "image": "2.jpg", "name": "02.webp", "width": 800, "height": 1200 },
          "3": { "image": "3.jpg", "name": "03.webp", "width": 800, "height": 1200 },
          "4": { "image": "decoy.jpg", "name": "read-on-flame.webp", "width": 400, "height": 600, "decoy": true }
        }
      }
    }
  }
}</script>
</head><body><div>chapter page</div></body></html>`

// ─── Mock fetch helper ──────────────────────────────────────────────────────

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}

const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } })
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('FlameComicsSource', () => {
  // ── searchManga ───────────────────────────────────────────────────────────

  it('searchManga returns matching series by case-insensitive substring', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => json(SERIES_LIST_JSON) }) })
    const { data, total } = await s.searchManga('pandora')
    expect(total).toBe(1)
    expect(data).toHaveLength(1)
    expect(data[0]!.id).toBe('1')
    expect(data[0]!.title).toBe('Pandora Hearts')
    expect(data[0]!.status).toBe(MangaStatus.Ongoing)
    expect(data[0]!.coverUrl).toBe('https://cdn.flamecomics.xyz/covers/pandora.jpg')
    expect(data[0]!.tags).toEqual([])
  })

  it('searchManga returns all series on empty query', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => json(SERIES_LIST_JSON) }) })
    const { data, total } = await s.searchManga('   ')
    expect(total).toBe(4)
    expect(data).toHaveLength(4)
  })

  it('searchManga maps status codes: 1=Ongoing, 2=Completed, 3=Hiatus, 4=Cancelled', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => json(SERIES_LIST_JSON) }) })
    const { data } = await s.searchManga('')
    const byId = new Map(data.map(d => [d.id, d]))
    expect(byId.get('1')!.status).toBe(MangaStatus.Ongoing)
    expect(byId.get('2')!.status).toBe(MangaStatus.Completed)
    expect(byId.get('3')!.status).toBe(MangaStatus.Hiatus)
    expect(byId.get('4')!.status).toBe(MangaStatus.Cancelled)
  })

  it('searchManga returns null coverUrl when image is empty', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => json(SERIES_LIST_JSON) }) })
    const { data } = await s.searchManga('Axed')
    expect(data).toHaveLength(1)
    expect(data[0]!.coverUrl).toBeNull()
  })

  it('searchManga applies limit and offset', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => json(SERIES_LIST_JSON) }) })
    const { data, total } = await s.searchManga('', { limit: 2, offset: 1 })
    expect(total).toBe(4)
    expect(data).toHaveLength(2)
    expect(data[0]!.id).toBe('2')
    expect(data[1]!.id).toBe('3')
  })

  it('searchManga ignores limit <= 0 and returns all matches', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => json(SERIES_LIST_JSON) }) })
    const { data } = await s.searchManga('', { limit: 0 })
    expect(data).toHaveLength(4)
  })

  // ── getManga ──────────────────────────────────────────────────────────────

  it('getManga extracts metadata from JSON-LD and status from listing', async () => {
    const routes: Record<string, (url: string) => Response> = {
      '/series/1': () => html(SERIES_DETAIL_HTML),
      '/api/series?page=1': () => json(SERIES_LIST_JSON)
    }
    const s = new FlameComicsSource({ fetch: mockFetch(routes) })
    const manga = await s.getManga('1')
    expect(manga.id).toBe('1')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.description).toBe('Oz Vessalius heir to one of the duke houses discovers a world of mystery.')
    expect(manga.author).toBe('Jun Mochizuki')
    expect(manga.artist).toBe('Jun Mochizuki')
    expect(manga.tags).toEqual(['Fantasy', 'Mystery', 'Adventure'])
    expect(manga.status).toBe(MangaStatus.Ongoing)
    expect(manga.coverUrl).toBe('https://cdn.flamecomics.xyz/covers/pandora.jpg')
    expect(manga.translations.titles.en).toBe('Pandora Hearts')
    expect(manga.translations.descriptions.en).toBe('Oz Vessalius heir to one of the duke houses discovers a world of mystery.')
    expect(manga.translations.altTitles.en).toEqual(['\u30d1\u30f3\u30c9\u30e9\u30cf\u30fc\u30c4', 'Pandora no Hearts'])
    expect(manga.translations.tags.en).toEqual(['Fantasy', 'Mystery', 'Adventure'])
  })

  it('getManga skips Organization JSON-LD and uses the series block', async () => {
    const pageHtml = `<html><head>
<script type="application/ld+json">${JSON.stringify({
      '@type': 'Organization',
      name: 'Flame Comics',
      description: 'We are a scanlation group, that dedicates itself to creating quality English translations for Mangas, Manhwas, and Manhuas!'
    })}</script>
<script type="application/ld+json">${JSON.stringify({
      '@type': 'WebSite',
      name: 'Flame Comics'
    })}</script>
<script type="application/ld+json">${JSON.stringify({
      '@type': 'CreativeWorkSeries',
      name: 'Solo Leveling',
      description: 'Sung Jin-Woo is an E-rank Hunter.',
      image: 'https://cdn.flamecomics.xyz/uploads/images/series/1/thumbnail.png',
      genre: ['Action', 'Fantasy'],
      author: { '@type': 'Person', name: 'Chugong' },
      illustrator: { '@type': 'Person', name: 'Redice Studio' }
    })}</script>
</head><body></body></html>`
    const s = new FlameComicsSource({
      fetch: mockFetch({
        '/series/1': () => html(pageHtml),
        '/api/series?page=1': () => json([{ id: 1, label: 'Solo Leveling', status: 'Completed', image: 'thumbnail.png', chapter_count: '200' }])
      })
    })
    const manga = await s.getManga('1')
    expect(manga.title).toBe('Solo Leveling')
    expect(manga.description).toBe('Sung Jin-Woo is an E-rank Hunter.')
    expect(manga.author).toBe('Chugong')
    expect(manga.status).toBe(MangaStatus.Completed)
    expect(manga.coverUrl).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/thumbnail.png')
  })

  it('getManga prefers __NEXT_DATA__ series over Organization JSON-LD', async () => {
    const pageHtml = `<html><head>
<script type="application/ld+json">${JSON.stringify({
      '@type': 'Organization',
      name: 'Flame Comics',
      description: 'We are a scanlation group'
    })}</script>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: {
          series: {
            series_id: 1,
            title: 'Solo Leveling',
            description: '<p>10 years ago, after the Gate opened.</p>',
            type: 'Manhwa',
            country: 'KR',
            tags: ['Action', 'Fantasy'],
            author: ['Chugong'],
            artist: ['Redice Studio'],
            status: 'Completed',
            cover: 'thumbnail.png',
            last_edit: 1771776575,
            altTitles: [' Only I Level Up ']
          }
        }
      }
    })}</script>
</head><body></body></html>`
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1': () => html(pageHtml) }) })
    const manga = await s.getManga('1')
    expect(manga.title).toBe('Solo Leveling')
    expect(manga.description).toBe('10 years ago, after the Gate opened.')
    expect(manga.status).toBe(MangaStatus.Completed)
    expect(manga.originFormat).toBe('manhwa')
    expect(manga.isWebtoon).toBe(true)
    expect(manga.coverUrl).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/thumbnail.png?1771776575')
    expect(manga.translations.altTitles.en).toEqual(['Only I Level Up'])
  })

  it('searchManga maps string statuses and bare thumbnail filenames', async () => {
    const s = new FlameComicsSource({
      fetch: mockFetch({
        '/api/series?page=1': () => json([
          { id: 1, label: 'Solo Leveling', status: 'Completed', image: 'thumbnail.png', chapter_count: '200' }
        ])
      })
    })
    const { data } = await s.searchManga('solo')
    expect(data[0]!.status).toBe(MangaStatus.Completed)
    expect(data[0]!.coverUrl).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/thumbnail.png')
  })

  it('getManga throws NOT_FOUND when JSON-LD is missing', async () => {
    const routes: Record<string, (url: string) => Response> = {
      '/series/999': () => html('<html><body>not found</body></html>'),
      '/api/series?page=1': () => json(SERIES_LIST_JSON)
    }
    const s = new FlameComicsSource({ fetch: mockFetch(routes) })
    await expect(s.getManga('999')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getManga falls back to Ongoing status when series is missing from listing', async () => {
    const routes: Record<string, (url: string) => Response> = {
      '/series/1': () => html(SERIES_DETAIL_HTML),
      '/api/series?page=1': () => json([])
    }
    const s = new FlameComicsSource({ fetch: mockFetch(routes) })
    const manga = await s.getManga('1')
    expect(manga.status).toBe(MangaStatus.Ongoing)
  })

  it('getManga falls back to Ongoing when status listing fetch fails', async () => {
    const routes: Record<string, (url: string) => Response> = {
      '/series/1': () => html(SERIES_DETAIL_HTML),
      '/api/series?page=1': () => new Response('', { status: 500 })
    }
    const s = new FlameComicsSource({ fetch: mockFetch(routes) })
    const manga = await s.getManga('1')
    expect(manga.status).toBe(MangaStatus.Ongoing)
  })

  // ── getMangaChapters ──────────────────────────────────────────────────────

  it('getMangaChapters returns chapters sorted by number descending', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series/chapter/list': () => json(CHAPTERS_JSON) }) })
    const { data, total } = await s.getMangaChapters('1')
    expect(total).toBe(3)
    expect(data[0]!.chapterNumber).toBe(2)
    expect(data[1]!.chapterNumber).toBe(1)
    expect(data[2]!.chapterNumber).toBe(0.5)
  })

  it('getMangaChapters encodes chapter id as <seriesId>_<token>', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series/chapter/list': () => json(CHAPTERS_JSON) }) })
    const { data } = await s.getMangaChapters('1')
    expect(data[0]!.id).toBe('1_ch-002-abc')
    expect(data[1]!.id).toBe('1_ch-001-xyz')
    expect(data[2]!.id).toBe('1_ch-000-5bc')
  })

  it('getMangaChapters marks each chapter with language en', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series/chapter/list': () => json(CHAPTERS_JSON) }) })
    const { data } = await s.getMangaChapters('1')
    expect(data.every(c => c.language === 'en')).toBe(true)
    expect(data[0]!.pagesCount).toBe(0)
    expect(data[0]!.isUnavailable).toBe(false)
    expect(data[0]!.scanlatorId).toBeNull()
  })

  it('getMangaChapters throws NOT_FOUND when response has no chapters', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series/chapter/list': () => json({ chapters: [] }) }) })
    await expect(s.getMangaChapters('1')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters throws NOT_FOUND when chapters key is missing', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series/chapter/list': () => json({}) }) })
    await expect(s.getMangaChapters('1')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters throws NOT_FOUND for non-English language filter', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series/chapter/list': () => json(CHAPTERS_JSON) }) })
    await expect(s.getMangaChapters('1', { language: 'fr' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  // ── getChapterPages ───────────────────────────────────────────────────────

  it('getChapterPages returns ordered image URLs, filtering decoy pages', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/ch-001-xyz': () => html(CHAPTER_PAGE_HTML) }) })
    const pages = await s.getChapterPages('1_ch-001-xyz')
    expect(pages).toHaveLength(3)
    expect(pages[0]!.url).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/01.webp?v1704067200')
    expect(pages[1]!.url).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/02.webp?v1704067200')
    expect(pages[2]!.url).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/03.webp?v1704067200')
  })

  it('getChapterPages appends numeric edit_time as a query string', async () => {
    const numericEditHtml = CHAPTER_PAGE_HTML.replace('"edit_time": "v1704067200"', '"edit_time": 1695081600')
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/ch-001-xyz': () => html(numericEditHtml) }) })
    const pages = await s.getChapterPages('1_ch-001-xyz')
    expect(pages[0]!.url).toBe('https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/01.webp?1695081600')
  })

  it('getChapterPages throws NOT_FOUND for malformed chapter id (no separator)', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({}) })
    await expect(s.getChapterPages('no-separator-here')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getChapterPages throws NOT_FOUND when separator is at position 0', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({}) })
    await expect(s.getChapterPages('_tokenonly')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getChapterPages throws NOT_FOUND when separator is at the end', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({}) })
    await expect(s.getChapterPages('1_')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getChapterPages throws NOT_FOUND when __NEXT_DATA__ is missing', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/abc': () => html('<html><body>no script</body></html>') }) })
    await expect(s.getChapterPages('1_abc')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getChapterPages throws NOT_FOUND when all images are decoys', async () => {
    const allDecoysHtml = `<html><head><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"chapter":{"edit_time":"v1","images":{"1":{"image":"x","name":"d1.webp","width":1,"height":1,"decoy":true}}}}}}</script></head></html>`
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/abc': () => html(allDecoysHtml) }) })
    await expect(s.getChapterPages('1_abc')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getChapterPages throws NOT_FOUND when images block is empty', async () => {
    const emptyImagesHtml = `<html><head><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"chapter":{"edit_time":"v1","images":{}}}}}</script></head></html>`
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/abc': () => html(emptyImagesHtml) }) })
    await expect(s.getChapterPages('1_abc')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  // ── Error mapping ─────────────────────────────────────────────────────────

  it('maps 429 to RATE_LIMITED on JSON API', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('maps 404 to NOT_FOUND on JSON API', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => new Response('', { status: 404 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('maps 500 to UPSTREAM_ERROR on JSON API', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/api/series?page=1': () => new Response('', { status: 500 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })

  it('maps 429 to RATE_LIMITED on HTML fetch (getManga)', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1': () => new Response('', { status: 429 }) }) })
    await expect(s.getManga('1')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('maps 404 to NOT_FOUND on HTML fetch (getManga)', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1': () => new Response('', { status: 404 }) }) })
    await expect(s.getManga('1')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('maps 429 to RATE_LIMITED on chapter pages fetch', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/abc': () => new Response('', { status: 429 }) }) })
    await expect(s.getChapterPages('1_abc')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('maps 404 to NOT_FOUND on chapter pages fetch', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/abc': () => new Response('', { status: 404 }) }) })
    await expect(s.getChapterPages('1_abc')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('maps 403 to UPSTREAM_ERROR on chapter pages fetch', async () => {
    const s = new FlameComicsSource({ fetch: mockFetch({ '/series/1/abc': () => new Response('', { status: 403 }) }) })
    await expect(s.getChapterPages('1_abc')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })

  // ── Constructor options ───────────────────────────────────────────────────

  it('honors custom baseUrl and cdnUrl', async () => {
    const customFetch = mockFetch({
      '/api/custom/search': () => json(SERIES_LIST_JSON)
    })
    const s = new FlameComicsSource({
      baseUrl: 'https://custom-flame.example/api/custom/search-root',
      cdnUrl: 'https://custom-cdn.example/img',
      fetch: customFetch
    })
    // The search URL would be ${baseUrl}/api/series?page=1 → .../api/custom/search-root/api/series?page=1
    // But our route matches '/api/custom/search' which is a substring of that URL
    const { data } = await s.searchManga('pandora')
    expect(data[0]!.coverUrl).toBe('https://custom-cdn.example/img/covers/pandora.jpg')
  })
})
