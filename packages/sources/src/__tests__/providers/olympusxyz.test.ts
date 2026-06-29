import { describe, it, expect, vi } from 'vitest'
import { OlympusXYZSource } from '../../providers/olympusxyz/index'
import { MangaStatus } from '../../constants'

// ─── Mock data builders ─────────────────────────────────────────────────────

/** Wrap a JSON value into an HTML document containing #__NUXT_DATA__. */
function nuxtPage(payload: unknown): string {
  return `<html><head>
<script id="__NUXT_DATA__" type="application/json">${JSON.stringify(payload)}</script>
</head><body></body></html>`
}

// ─── Mock fetch helper ──────────────────────────────────────────────────────

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}

const html = (h: string, s = 200) =>
  new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })
const jsonResponse = (body: unknown, s = 200) =>
  new Response(JSON.stringify(body), {
    status: s,
    headers: { 'Content-Type': 'application/json' },
  })

// ─── Mock data ──────────────────────────────────────────────────────────────

const MANGA_ID = 'comic-resurreccion-solitaria'

/** Build a /api/series list item. */
function seriesItem(overrides: {
  id?: number
  name?: string
  slug?: string
  statusName?: string
  cover?: string
} = {}): Record<string, unknown> {
  return {
    id: overrides.id ?? 1,
    name: overrides.name ?? 'Resurreccion Solitaria',
    slug: overrides.slug ?? 'resurreccion-solitaria',
    status: { id: 1, name: overrides.statusName ?? 'Activo' },
    type: 'comic',
    cover: overrides.cover ?? 'https://media.imagesolymp.xyz/covers/r.jpg',
  }
}

/** Full /api/series JSON response: 15 items covering all status strings. */
function seriesListResponse(): Record<string, unknown> {
  const statuses = ['Activo', 'Finalizado', 'Pausado', 'Cancelado', 'Abandonado']
  const items = Array.from({ length: 15 }, (_, i) =>
    seriesItem({
      id: i + 1,
      name: i === 0 ? 'Resurreccion Solitaria' : `Other Series ${i}`,
      slug: i === 0 ? 'resurreccion-solitaria' : `other-series-${i}`,
      statusName: i < statuses.length ? statuses[i] : 'Activo',
    }),
  )
  return { data: items, total: 15, per_page: 15, current_page: 1 }
}

/** __NUXT_DATA__ payload for /series/<id>: series object + chapter array. */
const SERIES_NUXT_PAYLOAD: unknown[] = [
  {
    name: 'Resurrección Solitaria',
    slug: 'resurreccion-solitaria',
    summary: 'Un manga de acción y fantasía.',
    status: { id: 1, name: 'Activo' },
    genres: [{ name: 'Acción' }, { name: 'Fantasía' }],
    cover: 'https://media.imagesolymp.xyz/covers/resurreccion.jpg',
    type: 'comic',
  },
  [
    { id: 101, name: '1', published_at: '2024-01-01T00:00:00Z' },
    { id: 102, name: '2', published_at: '2024-01-08T00:00:00Z' },
    { id: 103, name: '10.5', published_at: '2024-02-01T00:00:00Z' },
  ],
]

const SERIES_DETAIL_HTML = nuxtPage(SERIES_NUXT_PAYLOAD)

/** __NUXT_DATA__ payload for /capitulo/<id>/<slug>: pages array. */
const CHAPTER_PAGES_HTML = nuxtPage([
  'https://media.imagesolymp.xyz/chapters/101/01.jpg',
  'https://media.imagesolymp.xyz/chapters/101/02.jpg',
  'https://media.imagesolymp.xyz/chapters/101/03.jpg',
])

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('OlympusXYZSource', () => {
  // ── searchManga ──────────────────────────────────────────────────────────

  it('searchManga returns matching results from /api/series', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/api/series': () => jsonResponse(seriesListResponse()) }),
    })
    const { data, total } = await s.searchManga('resurreccion')
    expect(total).toBe(1)
    expect(data[0]!.title).toBe('Resurreccion Solitaria')
    expect(data[0]!.id).toBe('comic-resurreccion-solitaria')
    expect(data[0]!.status).toBe(MangaStatus.Ongoing)
    expect(data[0]!.coverUrl).toBe('https://media.imagesolymp.xyz/covers/r.jpg')
  })

  it('searchManga maps all Spanish status strings to MangaStatus', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/api/series': () => jsonResponse(seriesListResponse()) }),
    })
    const { data } = await s.searchManga('')
    const byName: Record<string, unknown> = {}
    for (const r of data) byName[r.title] = r.status
    expect(byName['Resurreccion Solitaria']).toBe(MangaStatus.Ongoing) // Activo
    expect(byName['Other Series 1']).toBe(MangaStatus.Completed) // Finalizado
    expect(byName['Other Series 2']).toBe(MangaStatus.Hiatus) // Pausado
    expect(byName['Other Series 3']).toBe(MangaStatus.Cancelled) // Cancelado
    expect(byName['Other Series 4']).toBe(MangaStatus.Cancelled) // Abandonado
  })

  it('searchManga returns empty for non-matching query', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/api/series': () => jsonResponse(seriesListResponse()) }),
    })
    const { data, total } = await s.searchManga('xyznomatch')
    expect(total).toBe(0)
    expect(data).toEqual([])
  })

  it('searchManga paginates across multiple pages when total > per_page', async () => {
    let calls = 0
    const pages: Record<string, unknown> = {
      'page=1': {
        data: Array.from({ length: 15 }, (_, i) =>
          seriesItem({ id: i + 1, name: `Series ${i}`, slug: `s-${i}` })),
        total: 30,
        per_page: 15,
        current_page: 1,
      },
      'page=2': {
        data: Array.from({ length: 15 }, (_, i) =>
          seriesItem({ id: i + 16, name: `Series ${i + 15}`, slug: `s-${i + 15}` })),
        total: 30,
        per_page: 15,
        current_page: 2,
      },
    }
    const s = new OlympusXYZSource({
      fetch: mockFetch({
        '/api/series': (url) => {
          calls += 1
          const match = url.match(/page=(\d+)/)
          const key = match ? `page=${match[1]}` : 'page=1'
          return jsonResponse(pages[key] ?? { data: [], total: 30, per_page: 15 })
        },
      }),
    })
    const { total } = await s.searchManga('')
    expect(total).toBe(30)
    expect(calls).toBe(2)
  })

  // ── getManga ─────────────────────────────────────────────────────────────

  it('getManga extracts title, description, status, and tags from __NUXT_DATA__', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/series/': () => html(SERIES_DETAIL_HTML) }),
    })
    const manga = await s.getManga(MANGA_ID)
    expect(manga.title).toBe('Resurrección Solitaria')
    expect(manga.description).toBe('Un manga de acción y fantasía.')
    expect(manga.status).toBe(MangaStatus.Ongoing)
    expect(manga.tags).toEqual(['Acción', 'Fantasía'])
    expect(manga.coverUrl).toBe('https://media.imagesolymp.xyz/covers/resurreccion.jpg')
    expect(manga.author).toBeNull()
    expect(manga.artist).toBeNull()
    expect(manga.id).toBe(MANGA_ID)
    expect(manga.translations.titles.es).toBe('Resurrección Solitaria')
    expect(manga.translations.descriptions.es).toBe('Un manga de acción y fantasía.')
    expect(manga.translations.tags.es).toEqual(['Acción', 'Fantasía'])
  })

  it('getManga throws NOT_FOUND when __NUXT_DATA__ has no series object', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/series/': () => html(nuxtPage([1, 2, 3])) }),
    })
    await expect(s.getManga(MANGA_ID)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getManga maps Finalizado status to Completed', async () => {
    const payload = [
      {
        name: 'Serie Finalizada',
        slug: 'serie-finalizada',
        summary: 'Resumen.',
        status: { id: 2, name: 'Finalizado' },
        cover: 'https://media.imagesolymp.xyz/covers/f.jpg',
      },
    ]
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/series/': () => html(nuxtPage(payload)) }),
    })
    const manga = await s.getManga('comic-serie-finalizada')
    expect(manga.status).toBe(MangaStatus.Completed)
  })

  // ── getMangaChapters ─────────────────────────────────────────────────────

  it('getMangaChapters lists chapters sorted by number descending', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/series/': () => html(SERIES_DETAIL_HTML) }),
    })
    const { data, total } = await s.getMangaChapters(MANGA_ID)
    expect(total).toBe(3)
    // Sorted descending: 10.5, 2, 1
    expect(data[0]!.chapterNumber).toBe(10.5)
    expect(data[1]!.chapterNumber).toBe(2)
    expect(data[2]!.chapterNumber).toBe(1)
    expect(data[0]!.language).toBe('es')
    expect(data[0]!.id).toBe(`103_${MANGA_ID}`)
    expect(data[2]!.id).toBe(`101_${MANGA_ID}`)
    expect(data[0]!.scanlatorId).toBe('olympus')
  })

  it('getMangaChapters filters out non-Spanish languages', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/series/': () => html(SERIES_DETAIL_HTML) }),
    })
    const { data, total } = await s.getMangaChapters(MANGA_ID, { language: 'fr' })
    expect(total).toBe(0)
    expect(data).toEqual([])
  })

  it('getMangaChapters keeps chapters when language is es', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/series/': () => html(SERIES_DETAIL_HTML) }),
    })
    const { total } = await s.getMangaChapters(MANGA_ID, { language: 'es' })
    expect(total).toBe(3)
  })

  it('getMangaChapters returns empty when no chapter array in payload', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({
        '/series/': () => html(
          nuxtPage([{ name: 'No Chapters', slug: 'no-chapters', summary: 'x' }]),
        ),
      }),
    })
    const { data, total } = await s.getMangaChapters(MANGA_ID)
    expect(total).toBe(0)
    expect(data).toEqual([])
  })

  // ── getChapterPages ──────────────────────────────────────────────────────

  it('getChapterPages returns ordered image URLs from __NUXT_DATA__', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/capitulo/': () => html(CHAPTER_PAGES_HTML) }),
    })
    const pages = await s.getChapterPages(`101_${MANGA_ID}`)
    expect(pages).toHaveLength(3)
    expect(pages[0]!.url).toBe('https://media.imagesolymp.xyz/chapters/101/01.jpg')
    expect(pages[1]!.url).toBe('https://media.imagesolymp.xyz/chapters/101/02.jpg')
    expect(pages[2]!.url).toBe('https://media.imagesolymp.xyz/chapters/101/03.jpg')
  })

  it('getChapterPages throws PARSE_ERROR for malformed chapter id', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({ '/capitulo/': () => html(CHAPTER_PAGES_HTML) }),
    })
    await expect(s.getChapterPages('no-separator')).rejects.toMatchObject({
      code: 'PARSE_ERROR',
    })
  })

  it('getChapterPages throws NOT_FOUND when pages array is absent', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({
        '/capitulo/': () => html(nuxtPage([{ id: 1, name: 'x' }])),
      }),
    })
    await expect(s.getChapterPages(`101_${MANGA_ID}`)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  // ── error mapping ────────────────────────────────────────────────────────

  it('maps HTTP 429 to RATE_LIMITED', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({
        'olympusxyz.com': () => new Response('', { status: 429 }),
      }),
    })
    await expect(s.searchManga('test')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    })
  })

  it('maps HTTP 404 to NOT_FOUND', async () => {
    const s = new OlympusXYZSource({
      fetch: mockFetch({
        'olympusxyz.com': () => new Response('', { status: 404 }),
      }),
    })
    await expect(s.getManga(MANGA_ID)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })
})
