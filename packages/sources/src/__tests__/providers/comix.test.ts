import { describe, it, expect, vi } from 'vitest'
import { ComixSource } from '../../providers/comix/index'

// ─── Mock Comix responses ──────────────────────────────────────────────────

const SEARCH_JSON = {
  result: {
    items: [
      { slug: 'rm2xv-pandora-hearts', title: 'Pandora Hearts', synopsis: 'A manga', status: 'completed', rated_avg: 9, follows_total: 1000, poster: { large: 'https://comix.to/cover.jpg' } },
    ],
    pagination: { current_page: 1, last_page: 1 },
  },
}

// RSC payload: self.__next_f.push([1,"d:{...json...}"])
const RSC_MANGA_HTML = `<html><body>
<script>self.__next_f.push([1,"d:{\\"manga\\":{\\"hid\\":\\"rm2xv\\",\\"slug\\":\\"rm2xv-pandora-hearts\\",\\"title\\":\\"Pandora Hearts\\",\\"synopsis\\":\\"A fantasy manga\\",\\"status\\":\\"completed\\",\\"poster\\":{\\"large\\":\\"https://comix.to/cover.jpg\\"},\\"genre\\":[{\\"title\\":\\"Fantasy\\"}],\\"author\\":[{\\"title\\":\\"Jun Mochizuki\\"}],\\"artist\\":[{\\"title\\":\\"Jun Mochizuki\\"}],\\"alt_titles\\":[\\"\\u30d1\\u30f3\\u30c9\\u30e9\\u30cf\\u30fc\\u30c4\\"]}}"])</script>
</body></html>`

const RSC_PAGES_HTML = `<html><body>
<script>self.__next_f.push([1,"d:{\\"chapter\\":{\\"images\\":[{\\"url\\":\\"https://comix.to/page1.jpg\\"},{\\"url\\":\\"https://comix.to/page2.jpg\\"}]}}"])</script>
</body></html>`

const CHAPTERS_JSON = {
  result: {
    items: [
      { chapter_id: 1, name: 'Ch1', number: '1', created_at: 1700000000, is_official: 1, scanlation_group: { name: 'ScanGroup' }, lang: 'en' },
      { chapter_id: 2, name: 'Ch2', number: '2', created_at: 1700100000, is_official: 0, scanlation_group: null, lang: 'en' },
    ],
    pagination: { current_page: 1, last_page: 1 },
  },
}

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } })
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

describe('ComixSource', () => {
  it('searchManga returns results', async () => {
    const s = new ComixSource({ fetch: mockFetch({ '/api/v2/manga': () => json(SEARCH_JSON) }) })
    const { data, total } = await s.searchManga('pandora')
    expect(data).toHaveLength(1)
    expect(data[0]!.title).toBe('Pandora Hearts')
    expect(data[0]!.status).toBe('completed')
  })

  it('getManga extracts from RSC payload', async () => {
    const s = new ComixSource({ fetch: mockFetch({ '/title/': () => html(RSC_MANGA_HTML) }) })
    const manga = await s.getManga('rm2xv-pandora-hearts')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.author).toBe('Jun Mochizuki')
    expect(manga.tags).toContain('Fantasy')
  })

  it('getManga throws NOT_FOUND when no RSC payload', async () => {
    const s = new ComixSource({ fetch: mockFetch({ '/title/': () => html('<html></html>') }) })
    await expect(s.getManga('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters returns chapters', async () => {
    const s = new ComixSource({ fetch: mockFetch({ '/api/v2/manga/': () => json(CHAPTERS_JSON) }) })
    const { data, total } = await s.getMangaChapters('rm2xv-pandora-hearts')
    expect(total).toBe(2)
    expect(data[0]!.chapterNumber).toBe(1)
    expect(data[0]!.scanlatorId).toBe('ScanGroup')
  })

  it('getChapterPages extracts images from RSC', async () => {
    const s = new ComixSource({ fetch: mockFetch({ '/title/': () => html(RSC_PAGES_HTML) }) })
    const pages = await s.getChapterPages('rm2xv-pandora-hearts/1-chapter-1')
    expect(pages).toHaveLength(2)
    expect(pages[0]!.url).toContain('page1.jpg')
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new ComixSource({ fetch: mockFetch({ '/api/v2/manga': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
