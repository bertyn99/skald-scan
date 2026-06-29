import { describe, it, expect, vi } from 'vitest'
import { AsuraScansSource } from '../../providers/asurascans/index'
import { MangaStatus } from '../../constants'

// ─── Astro island HTML builder ──────────────────────────────────────────────

/** Entity-encode a JSON string for use inside an HTML attribute value. */
function entityEncode(json: string): string {
  return json
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** Build a minimal <astro-island> element with the given props. */
function astroIsland(props: Record<string, unknown>): string {
  const encoded = entityEncode(JSON.stringify(props))
  return `<astro-island component-url="/_astro/TS.js" component-export="default" props="${encoded}"></astro-island>`
}

// ─── Mock manga data in Astro tuple format ──────────────────────────────────
// Astro serialises values as [type, value] tuples:
//   [0, value]  → literal
//   [1, [..]]   → array (each element recursively decoded)

const PANDORA_PROPS: Record<string, unknown> = {
  items: [1, [[0, {
    slug: 'pandora-hearts',
    title: 'Pandora Hearts',
    status: 'Ongoing',
    cover_url: 'https://example.com/cover.jpg',
    description: 'A fantasy manga.',
    genres: [1, [[0, { name: 'Fantasy', slug: 'fantasy' }], [0, { name: 'Mystery', slug: 'mystery' }]]],
    chapter_count: 10,
    author: 'Jun Mochizuki',
  }]]],
}

const HOMEPAGE_HTML = `<html><body>${astroIsland(PANDORA_PROPS)}</body></html>`

// ─── Mock fetch helper ──────────────────────────────────────────────────────

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}

const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('AsuraScansSource', () => {
  it('searchManga returns matching results', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => html(HOMEPAGE_HTML) }) })
    const { data, total } = await s.searchManga('pandora')
    expect(total).toBeGreaterThanOrEqual(1)
    expect(data[0]!.title).toBe('Pandora Hearts')
    expect(data[0]!.id).toBe('pandora-hearts')
    expect(data[0]!.status).toBe(MangaStatus.Ongoing)
  })

  it('searchManga returns all manga when query matches nothing', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => html(HOMEPAGE_HTML) }) })
    const { data } = await s.searchManga('xyznomatch')
    expect(data.length).toBeGreaterThanOrEqual(1)
  })

  it('getManga extracts title and metadata', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => html(HOMEPAGE_HTML) }) })
    const manga = await s.getManga('pandora-hearts')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.status).toBe(MangaStatus.Ongoing)
    expect(manga.author).toBe('Jun Mochizuki')
    expect(manga.tags).toContain('Fantasy')
  })

  it('getManga throws NOT_FOUND when manga not in Astro data', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => html('<html></html>') }) })
    await expect(s.getManga('missing-slug')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters generates chapters from chapter_count (newest first)', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => html(HOMEPAGE_HTML) }) })
    const { data, total } = await s.getMangaChapters('pandora-hearts')
    expect(total).toBe(10)
    expect(data[0]!.chapterNumber).toBe(10)
    expect(data[9]!.chapterNumber).toBe(1)
    expect(data[0]!.language).toBe('en')
  })

  it('getMangaChapters returns empty for non-English language', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => html(HOMEPAGE_HTML) }) })
    const { data, total } = await s.getMangaChapters('pandora-hearts', { language: 'fr' })
    expect(total).toBe(0)
    expect(data).toEqual([])
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new AsuraScansSource({ fetch: mockFetch({ 'asurascans.com': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
