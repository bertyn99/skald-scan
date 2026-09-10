import { describe, it, expect, vi } from 'vitest'
import { WeebCentralSource } from '../../providers/weebcentral/index'

const SEARCH_HTML = `<html><body>
<article class="bg-base-300">
<section><a href="/series/01J76XY7/pandora-hearts">
<section class="hidden lg:block"><div class="tooltip"><a>Pandora Hearts</a></div></section>
</a></section>
<picture><source srcset="/cover.jpg" /><img src="/cover.jpg" /></picture>
</article>
</body></html>`

const MANGA_HTML = `<html><body>
<h1 class="text-2xl font-bold">Pandora Hearts</h1>
<picture><img src="/cover.jpg" /></picture>
<div><strong>Description</strong><p>A fantasy manga.</p></div>
<div><strong>Author(s)</strong><a>Jun Mochizuki</a></div>
<div><strong>Tags(s)</strong><a>Fantasy</a><a>Mystery</a></div>
<div><strong>Status</strong><a>Ongoing</a></div>
</body></html>`

const CHAPTERS_HTML = `<html><body>
<a href="/chapters/01K8VEA/ch1"><span class="grow"><span>Chapter 1</span></span></a>
<a href="/chapters/01K8VEB/ch2"><span class="grow"><span>Chapter 2</span></span></a>
</body></html>`

const PAGES_HTML = `<html><body>
<img src="https://scans.lastation.us/manga/example/0001-001.png" />
<img src="https://cdn.weebcentral.com/page2.jpg" />
<img src="https://cdn1.comicknew.pictures/example/1_1.0/en/abc/1.webp" />
<img src="/broken_image.jpg" />
</body></html>`

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

describe('WeebCentralSource', () => {
  it('searchManga returns results from HTMX fragment', async () => {
    const s = new WeebCentralSource({ fetch: mockFetch({ '/search/data': () => html(SEARCH_HTML) }) })
    const { data } = await s.searchManga('pandora')
    expect(data.length).toBeGreaterThanOrEqual(1)
  })

  it('getManga extracts title, author, tags', async () => {
    const s = new WeebCentralSource({ fetch: mockFetch({ '/series/': () => html(MANGA_HTML) }) })
    const manga = await s.getManga('01J76XY7/pandora-hearts')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.author).toContain('Jun Mochizuki')
    expect(manga.tags).toContain('Fantasy')
  })

  it('getManga throws NOT_FOUND when no title', async () => {
    const s = new WeebCentralSource({ fetch: mockFetch({ '/series/': () => html('<html></html>') }) })
    await expect(s.getManga('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters parses chapter list fragment', async () => {
    const s = new WeebCentralSource({ fetch: mockFetch({ '/full-chapter-list': () => html(CHAPTERS_HTML) }) })
    const { data } = await s.getMangaChapters('01J76XY7/pandora-hearts')
    expect(data).toHaveLength(2)
    expect(data[0]!.chapterNumber).toBe(1)
  })

  it('getChapterPages extracts images and filters broken_image', async () => {
    const s = new WeebCentralSource({ fetch: mockFetch({ '/images': () => html(PAGES_HTML) }) })
    const pages = await s.getChapterPages('01K8VEA')
    expect(pages).toHaveLength(3) // broken_image.jpg filtered out
    expect(pages[0]!.url).toContain('scans.lastation.us')
    expect(pages[2]!.url).toContain('comicknew.pictures')
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new WeebCentralSource({ fetch: mockFetch({ '/search/data': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
