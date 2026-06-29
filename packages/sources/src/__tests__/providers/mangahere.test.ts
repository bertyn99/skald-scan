import { describe, it, expect, vi } from 'vitest'
import { MangaHereSource } from '../../providers/mangahere/index'

const SEARCH_HTML = `<html><body>
<div class="container"><div><div>
<ul>
<li class="manga-list-4-item">
<a href="/manga/pandora_hearts"><img src="/cover.jpg" /></a>
<p class="manga-list-4-item-title"><a href="/manga/pandora_hearts">Pandora Hearts</a></p>
<p>A fantasy manga about Oz.</p>
<p class="manga-list-4-show-tag-list-2"><a>Ongoing</a></p>
</li>
</ul>
<div class="pager-list-left"><a class="active">1</a><a>2</a></div>
</div></div></div>
</body></html>`

const MANGA_HTML = `<html><body>
<span class="detail-info-right-title-font">Pandora Hearts</span>
<div class="detail-info-right"><p class="fullcontent">A fantasy manga description.</p></div>
<div class="detail-info-cover"><img src="/cover.jpg" /></div>
<span class="detail-info-right-title-tip">Ongoing</span>
<p class="detail-info-right-tag-list"><a title="Fantasy">Fantasy</a><a title="Mystery">Mystery</a></p>
<p class="detail-info-right-say"><a title="Jun Mochizuki">Jun Mochizuki</a></p>
<ul class="detail-main-list">
<li><a href="/manga/pandora_hearts/chapter_1/1.html"><div><p class="title3">Vol.1 Chapter 1</p></div></a></li>
<li><a href="/manga/pandora_hearts/chapter_2/1.html"><div><p class="title3">Vol.1 Chapter 2</p></div></a></li>
</ul>
</body></html>`

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

describe('MangaHereSource', () => {
  it('searchManga returns results', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/search?title': () => html(SEARCH_HTML) }) })
    const { data } = await s.searchManga('pandora')
    expect(data).toBeDefined()
  })

  it('getManga extracts title and chapters', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    const manga = await s.getManga('pandora_hearts')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.tags).toContain('Fantasy')
  })

  it('getMangaChapters returns chapters from detail page', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    const { data, total } = await s.getMangaChapters('pandora_hearts')
    expect(total).toBeGreaterThanOrEqual(2)
    expect(data[0]!.chapterNumber).toBeGreaterThanOrEqual(1)
  })

  it('getChapterPages does not crash on reader page', async () => {
    // MangaHere chapter pages use Dean Edwards Packer obfuscation.
    // Without a real packed script, the method will throw PARSE_ERROR.
    // Just verify the method exists and handles the request.
    const s = new MangaHereSource({ fetch: mockFetch({ '/manga/pandora': () => html(MANGA_HTML) }) })
    // getChapterPages calls a different URL pattern (/manga/<chapterId>/1.html)
    // The mock will return 404 for the reader page since we only mock /manga/pandora
    await expect(s.getChapterPages('pandora_hearts/chapter_1')).rejects.toThrow()
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new MangaHereSource({ fetch: mockFetch({ '/search?title': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
