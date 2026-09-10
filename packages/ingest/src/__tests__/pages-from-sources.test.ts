/**
 * Ingest download path without Cloudflare Queues: the same two source calls
 * `handleDownloadPages` makes after rate-limit — `pages()` then `fetchAsset()`.
 *
 * Chapter IDs and HTML/JSON fixtures come from `packages/sources` provider tests
 * (MangaDex / MangaPill / FlameComics). Live HTTP is not used here.
 *
 * Psyren in this repo is a MangaHere fixture, not one of these three sources.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSources, type Sources } from '@skald-scan/sources'

import { isAllowedExternalMediaUrl } from '../utils/media-ssrf.ts'

const MANGADEX_AT_HOME = {
  result: 'ok',
  baseUrl: 'https://uploads.mangadex.org',
  chapter: {
    hash: 'abc123',
    data: ['page1.jpg', 'page2.jpg'],
    dataSaver: ['page1-compressed.jpg', 'page2-compressed.jpg']
  }
}

const MANGAPILL_CHAPTER_HTML = `<html><body>
<chapter-page><div><picture><img data-src="https://cdn.example.com/1.jpg" /></picture></div></chapter-page>
<chapter-page><div><picture><img data-src="https://cdn.example.com/2.jpg" /></picture></div></chapter-page>
</body></html>`

const FLAMECOMICS_CHAPTER_HTML = `<html><head>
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

const IMAGE_BYTES = Buffer.from(
  'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  'base64'
)

const CHAPTER_FIXTURES = [
  {
    sourceId: 'mangadex',
    label: 'Pandora Hearts ch.1 (provider fixture)',
    chapterId: 'chapter-uuid-1',
    pageUrls: [
      'https://uploads.mangadex.org/data/abc123/page1.jpg',
      'https://uploads.mangadex.org/data/abc123/page2.jpg'
    ]
  },
  {
    sourceId: 'mangapill',
    label: 'One Piece ch.1 (provider + e2e fixture)',
    chapterId: '2-10001000/one-piece-chapter-1',
    pageUrls: [
      'https://cdn.example.com/1.jpg',
      'https://cdn.example.com/2.jpg'
    ]
  },
  {
    sourceId: 'flamecomics',
    label: 'Pandora Hearts ch.1 (provider fixture)',
    chapterId: '1_ch-001-xyz',
    pageUrls: [
      'https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/01.webp?v1704067200',
      'https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/02.webp?v1704067200',
      'https://cdn.flamecomics.xyz/uploads/images/series/1/ch-001-xyz/03.webp?v1704067200'
    ]
  }
] as const

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  })
}

function htmlResponse(html: string): Response {
  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html' }
  })
}

function imageResponse(): Response {
  return new Response(IMAGE_BYTES, {
    status: 200,
    headers: { 'Content-Type': 'image/webp' }
  })
}

const mockIngestFetch = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
  const url = requestUrl(input)

  if (url.includes('/at-home/')) {
    return jsonResponse(MANGADEX_AT_HOME)
  }
  if (url.includes('mangapill.com/chapters/')) {
    return htmlResponse(MANGAPILL_CHAPTER_HTML)
  }
  if (url.includes('flamecomics.xyz/series/') && !url.includes('cdn.')) {
    return htmlResponse(FLAMECOMICS_CHAPTER_HTML)
  }
  if (
    url.includes('uploads.mangadex.org/')
    || url.includes('cdn.example.com/')
    || url.includes('cdn.flamecomics.xyz/')
  ) {
    return imageResponse()
  }

  return new Response('Not found', { status: 404 })
})

async function ingestChapterWithoutQueue(
  sources: Sources,
  sourceId: string,
  chapterId: string
): Promise<{ urls: string[], images: Array<{ bytes: ArrayBuffer, contentType: string }> }> {
  const pages = await sources.pages(sourceId, chapterId)
  const images: Array<{ bytes: ArrayBuffer, contentType: string }> = []

  for (const page of pages) {
    expect(isAllowedExternalMediaUrl(page.url)).toBe(true)
    const asset = await sources.fetchAsset(page.url)
    images.push({ bytes: asset.bytes, contentType: asset.contentType })
  }

  return {
    urls: pages.map(page => page.url),
    images
  }
}

describe('ingest pages pipeline without queue', () => {
  let sources: Sources

  beforeEach(() => {
    mockIngestFetch.mockClear()
    vi.stubGlobal('fetch', mockIngestFetch as unknown as typeof fetch)
    sources = createSources()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(CHAPTER_FIXTURES)('$sourceId — $label', async (fixture) => {
    const result = await ingestChapterWithoutQueue(sources, fixture.sourceId, fixture.chapterId)

    expect(result.urls).toEqual([...fixture.pageUrls])
    expect(result.images).toHaveLength(fixture.pageUrls.length)
    for (const image of result.images) {
      expect(image.bytes.byteLength).toBe(IMAGE_BYTES.byteLength)
      expect(image.contentType).toBe('image/webp')
    }
  })
})
