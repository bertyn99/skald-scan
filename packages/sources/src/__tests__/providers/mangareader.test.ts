import { describe, it, expect, vi } from 'vitest'
import { MangaReaderSource } from '../../providers/mangareader/index'

// Selectors: search: div.manga_list-sbs div.mls-wrap div.item
// getManga: div.container → div.anisc-detail h2.manga-name
const SEARCH_HTML = `<html><body>
<div class="manga_list-sbs"><div class="mls-wrap">
<div class="item">
<a class="manga-poster" href="/pandora-hearts-123"><img src="/cover.jpg" /></a>
<div class="manga-detail"><h3 class="manga-name"><a href="/pandora-hearts-123">Pandora Hearts</a></h3></div>
</div>
</div></div>
</body></html>`

const MANGA_HTML = `<html><body>
<div class="container"><div>
<div class="anisc-detail">
<h2 class="manga-name">Pandora Hearts</h2>
<div class="sort-desc">
<div class="genres"><a>Fantasy</a></div>
<div class="anisc-info"><div class="item"><span class="item-head">Status:</span><span class="name">Ongoing</span></div></div>
</div>
<img class="manga-poster-img" src="/cover.jpg" />
</div>
<div class="modal-body"><div class="description-modal">A fantasy manga.</div></div>
</div></div>
</body></html>`

function mockFetch(routes: Record<string, (url: string) => Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    for (const [p, h] of Object.entries(routes)) if (url.includes(p)) return h(url)
    return new Response('Not found', { status: 404 })
  }) as unknown as typeof fetch
}
const html = (h: string, s = 200) => new Response(h, { status: s, headers: { 'Content-Type': 'text/html' } })

describe('MangaReaderSource', () => {
  it('searchManga returns results', async () => {
    const s = new MangaReaderSource({ fetch: mockFetch({ '/search': () => html(SEARCH_HTML) }) })
    const { data } = await s.searchManga('pandora')
    expect(data.length).toBeGreaterThanOrEqual(1)
  })

  it('getManga extracts title', async () => {
    const s = new MangaReaderSource({ fetch: mockFetch({ '/pandora': () => html(MANGA_HTML) }) })
    const manga = await s.getManga('pandora-hearts-123')
    expect(manga.title).toBe('Pandora Hearts')
  })

  it('getManga throws NOT_FOUND when missing', async () => {
    const s = new MangaReaderSource({ fetch: mockFetch({ '/missing': () => html('<html></html>') }) })
    await expect(s.getManga('missing-id')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('maps 429 to RATE_LIMITED', async () => {
    const s = new MangaReaderSource({ fetch: mockFetch({ '/search': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })
})
