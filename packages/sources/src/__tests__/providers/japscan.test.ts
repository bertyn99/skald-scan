import { describe, it, expect, vi } from 'vitest'
import { JapScanSource } from '../../providers/japscan/index'
import { MangaStatus } from '../../constants'

// ─── Mock HTML fixtures ─────────────────────────────────────────────────────

const UPDATES_HTML = `<html><body>
<div class="updates-list">
  <a href="/lecture-en-ligne/one-piece/">One Piece</a>
  <a href="/lecture-en-ligne/one-piece/1050/">Lire le chapitre 1050</a>
  <a href="/lecture-en-ligne/naruto/">Naruto</a>
  <a href="/lecture-en-ligne/solo-leveling/">Solo Leveling</a>
  <a href="/mangas/action/">Voir tout</a>
</div>
</body></html>`

const MANGA_DETAIL_HTML = `<html><body>
<h1>One Piece</h1>
<img src="/covers/one-piece.jpg" />
<p>Le roi des pirates, ce sera lui !</p>
<div>Statut: En cours</div>
<a href="/mangas/action/">Action</a>
<a href="/mangas/aventure/">Aventure</a>
</body></html>`

const CHAPTER_LIST_HTML = `<html><body>
<h1>One Piece</h1>
<div class="chapters">
  <a href="/lecture-en-ligne/one-piece/1050/">Chapitre 1050</a>
  <a href="/lecture-en-ligne/one-piece/1049/">Chapitre 1049</a>
  <a href="/lecture-en-ligne/one-piece/1048/">Chapitre 1048</a>
</div>
</body></html>`

const CHAPTER_PAGES_HTML = `<html><body>
<div class="reader">
  <img src="/uploads/one-piece/1050/01.jpg" />
  <img src="/uploads/one-piece/1050/02.jpg" />
  <img src="/uploads/one-piece/1050/03.jpg" />
</div>
</body></html>`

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

describe('JapScanSource', () => {
  it('searchManga returns matching results from /updates/', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/updates/': () => html(UPDATES_HTML) }) })
    const { data, total } = await s.searchManga('one piece')
    expect(total).toBe(1)
    expect(data[0]!.title).toBe('One Piece')
    expect(data[0]!.id).toBe('one-piece')
  })

  it('searchManga returns all entries when query is empty', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/updates/': () => html(UPDATES_HTML) }) })
    const { data, total } = await s.searchManga('')
    // 3 unique manga slugs (chapter links are de-duplicated by slug)
    expect(total).toBe(3)
    expect(data.length).toBe(3)
  })

  it('searchManga filters by substring (case-insensitive)', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/updates/': () => html(UPDATES_HTML) }) })
    const { data } = await s.searchManga('NARU')
    expect(data.length).toBe(1)
    expect(data[0]!.title).toBe('Naruto')
  })

  it('searchManga respects limit option', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/updates/': () => html(UPDATES_HTML) }) })
    const { data } = await s.searchManga('', { limit: 2 })
    expect(data.length).toBe(2)
  })

  it('searchManga maps 429 to RATE_LIMITED', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/updates/': () => new Response('', { status: 429 }) }) })
    await expect(s.searchManga('test')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('getManga throws UPSTREAM_ERROR on Cloudflare 403', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/': () => new Response('', { status: 403 }) }) })
    await expect(s.getManga('one-piece')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })

  it('getManga extracts metadata when accessible', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/one-piece/': () => html(MANGA_DETAIL_HTML) }) })
    const manga = await s.getManga('one-piece')
    expect(manga.title).toBe('One Piece')
    expect(manga.status).toBe(MangaStatus.Ongoing)
    expect(manga.tags).toContain('Action')
    expect(manga.tags).toContain('Aventure')
    expect(manga.coverUrl).toContain('one-piece.jpg')
  })

  it('getManga throws NOT_FOUND when page has no h1 title', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/': () => html('<html><body></body></html>') }) })
    await expect(s.getManga('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('getMangaChapters throws UPSTREAM_ERROR on Cloudflare 403', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/': () => new Response('', { status: 403 }) }) })
    await expect(s.getMangaChapters('one-piece')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })

  it('getMangaChapters parses chapter list when accessible', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/one-piece/': () => html(CHAPTER_LIST_HTML) }) })
    const { data, total } = await s.getMangaChapters('one-piece')
    expect(total).toBe(3)
    expect(data[0]!.chapterNumber).toBe(1050)
    expect(data[0]!.language).toBe('fr')
  })

  it('getChapterPages throws UPSTREAM_ERROR on Cloudflare 403', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/': () => new Response('', { status: 403 }) }) })
    await expect(s.getChapterPages('one-piece/1050')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })

  it('getChapterPages extracts image URLs when accessible', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/one-piece/1050/': () => html(CHAPTER_PAGES_HTML) }) })
    const pages = await s.getChapterPages('one-piece/1050')
    expect(pages.length).toBe(3)
    expect(pages[0]!.url).toContain('01.jpg')
  })

  it('getChapterPages throws NOT_FOUND when no images', async () => {
    const s = new JapScanSource({ fetch: mockFetch({ '/lecture-en-ligne/': () => html('<html><body><p>no images</p></body></html>') }) })
    await expect(s.getChapterPages('one-piece/999')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
