import { describe, it, expect, vi } from 'vitest'
import { MangaPillSource } from '../../providers/mangapill/index'

// Selectors: search: div.container div.my-3.justify-end > div
// getManga: div.container div.my-3 div.flex-col div.mb-3 h1
const SEARCH_HTML = `<html><body>
<div class="container">
<div class="my-3 justify-end">
<div>
<div><a href="/manga/123/pandora-hearts"><div><u class="mb-2">Pandora Hearts</u></div></a></div>
<div><a href="/manga/123/pandora-hearts"><img data-src="/cover.jpg" /></a></div>
</div>
</div>
</div>
</body></html>`

const MANGA_HTML = `<html><body>
<div class="container">
<div class="my-3">
<div class="flex-col">
<div class="mb-3"><h1>Pandora Hearts</h1></div>
<p class="text--secondary">A fantasy manga about Oz.</p>
<div class="gap-3 mb-3"><div>Status Completed</div></div>
<div class="mb-3"><div><div>Genres</div><a>Fantasy</a><a>Mystery</a></div></div>
<img data-src="/cover.jpg" />
</div>
</div>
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

const CHAPTER_HTML = `<html><body>
<chapter-page><div><picture><img data-src="https://cdn.example.com/1.jpg" /></picture></div></chapter-page>
<chapter-page><div><picture><img data-src="https://cdn.example.com/2.jpg" /></picture></div></chapter-page>
</body></html>`

describe('MangaPillSource', () => {
  it('searchManga returns results', async () => {
    const s = new MangaPillSource({ fetch: mockFetch({ '/search': () => html(SEARCH_HTML) }) })
    const { data } = await s.searchManga('pandora')
    expect(data.length).toBeGreaterThanOrEqual(1)
  })

  it('getManga extracts title and status', async () => {
    const s = new MangaPillSource({ fetch: mockFetch({ '/manga/': () => html(MANGA_HTML) }) })
    const manga = await s.getManga('123/pandora-hearts')
    expect(manga.title).toBe('Pandora Hearts')
    expect(manga.status).toBe('completed')
  })

  it('getManga throws NOT_FOUND for missing title', async () => {
    const s = new MangaPillSource({ fetch: mockFetch({ '/manga/': () => html('<html></html>') }) })
    await expect(s.getManga('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new MangaPillSource({ fetch: mockFetch({ '/search': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('getChapterPages keeps slash-separated chapter paths unencoded', async () => {
    const s = new MangaPillSource({
      fetch: mockFetch({
        '/chapters/2-10001000/one-piece-chapter-1': () => html(CHAPTER_HTML),
      }),
    })
    const pages = await s.getChapterPages('2-10001000/one-piece-chapter-1')
    expect(pages).toHaveLength(2)
    expect(pages[0]!.url).toContain('1.jpg')
  })
})
