import { describe, it, expect, vi } from 'vitest'
import { MangaKakalotSource } from '../../providers/mangakakalot/index'

const SEARCH_HTML = `<html><body>
<div class="panel_story_list">
<div class="story_item">
<a href="/manga/pandora-hearts-db9999"><h3><a>Pandora Hearts</a></h3></a>
<a href="/manga/pandora-hearts-db9999"><img src="/cover.jpg" /></a>
</div>
</div>
</body></html>`

const MANGA_HTML = `<html><body>
<div class="manga-info-top">
<div class="manga-info-pic"><img src="/cover.jpg" /></div>
<ul class="manga-info-text">
<li><h1>Pandora Hearts</h1></li>
<li><a>Jun Mochizuki</a></li>
<li>Status : Ongoing</li>
<li>Alternative : Pandora no Hearts</li>
<li>Genres : Fantasy , Mystery ,</li>
</ul>
</div>
<div id="noidungm">A fantasy manga description.</div>
</body></html>`

const CHAPTERS_JSON = {
  data: {
    chapters: [
      { chapter_slug: 'chapter-1', chapter_name: 'Chapter 1', chapter_num: 1, view: 100 },
      { chapter_slug: 'chapter-2', chapter_name: 'Chapter 2', chapter_num: 2, view: 95 },
    ],
  },
}

const PAGES_HTML = `<html><body>
<div class="container-chapter-reader">
<img src="https://cdn.mangakakalot.gg/page1.jpg" />
<img src="https://cdn.mangakakalot.gg/page2.jpg" />
</div>
</body></html>`

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } })

describe('MangaKakalotSource', () => {
  it('searchManga returns results', async () => {
    const s = new MangaKakalotSource({ fetch: mockFetch({ '/search/story/': () => html(SEARCH_HTML) }) })
    const { data } = await s.searchManga('pandora')
    expect(data).toBeDefined()
  })

  it('getManga extracts title', async () => {
    const s = new MangaKakalotSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    const manga = await s.getManga('pandora-hearts-db9999')
    expect(manga.title).toBe('Pandora Hearts')
  })

  it('getManga throws NOT_FOUND when no title', async () => {
    const s = new MangaKakalotSource({ fetch: mockFetch({ '/manga/': () => html('<html></html>') }) })
    await expect(s.getManga('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters returns from JSON API', async () => {
    const s = new MangaKakalotSource({ fetch: mockFetch({ '/api/manga/': () => json(CHAPTERS_JSON) }) })
    const { data, total } = await s.getMangaChapters('pandora-hearts-db9999')
    expect(total).toBe(2)
    expect(data[0]!.chapterNumber).toBe(1)
  })

  it('getChapterPages extracts images', async () => {
    const s = new MangaKakalotSource({ fetch: mockFetch({ '/manga/': () => html(PAGES_HTML) }) })
    const pages = await s.getChapterPages('pandora-hearts-db9999/chapter-1')
    expect(pages).toHaveLength(2)
    expect(pages[0]!.url).toContain('page1.jpg')
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new MangaKakalotSource({ fetch: mockFetch({ '/search/story/': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
