import { describe, expect, it, vi } from 'vitest'

import { createSources } from '../sources'
import { SourceError } from '../types'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const WEEBCENTRAL_404_HTML = `<!DOCTYPE html>
<html lang="en"><head><title>404 | Weeb Central</title></head>
<body>Page not found.</body></html>`

function mockFetch(handler: (url: string) => Response): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    return handler(url)
  }) as unknown as typeof fetch
}

describe('createSources().fetchAsset', () => {
  it('returns sniffed image bytes for a PNG body', async () => {
    const sources = createSources({
      origins: [],
      fetch: mockFetch(() => new Response(PNG_1X1, {
        status: 200,
        headers: { 'Content-Type': 'image/png' }
      }))
    })

    const asset = await sources.fetchAsset('https://official.lowee.us/manga/Eleceed/0001-001.png')
    expect(asset.contentType).toBe('image/png')
    expect(asset.bytes.byteLength).toBe(PNG_1X1.byteLength)
  })

  it('rejects a WeebCentral 404 HTML page served as HTTP 200', async () => {
    const sources = createSources({
      origins: [],
      fetch: mockFetch(() => new Response(WEEBCENTRAL_404_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html' }
      }))
    })

    await expect(sources.fetchAsset('https://official.lowee.us/manga/Eleceed/0001-001.png'))
      .rejects.toMatchObject({
        name: 'SourceError',
        code: 'UPSTREAM_ERROR'
      })
    await expect(sources.fetchAsset('https://official.lowee.us/manga/Eleceed/0001-001.png'))
      .rejects.toBeInstanceOf(SourceError)
  })

  it('rejects HTML even when the CDN claims image/png', async () => {
    const sources = createSources({
      origins: [],
      fetch: mockFetch(() => new Response(WEEBCENTRAL_404_HTML, {
        status: 200,
        headers: { 'Content-Type': 'image/png' }
      }))
    })

    await expect(
      sources.fetchAsset('https://cdn1.comicknew.pictures/eleceed/1.webp')
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })
})
