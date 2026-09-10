import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createR2Binding } from '../r2.ts'

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function requestOf(call: unknown[]): Request {
  const first = call[0]
  if (first instanceof Request) return first
  return new Request(String(first), call[1] as RequestInit)
}

describe('createR2Binding.delete', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function binding() {
    return createR2Binding({
      endpoint: 'https://acct.r2.cloudflarestorage.com',
      bucket: 'skald-scan-prod-manga',
      accessKeyId: 'id',
      secretAccessKey: 'secret'
    })
  }

  it('deletes a single key with HTTP DELETE', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    await binding().delete('manga/m/chapters/c/pages/1.webp')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const request = requestOf(fetchMock.mock.calls[0] as unknown[])
    expect(request.url).toContain('/skald-scan-prod-manga/manga/m/chapters/c/pages/1.webp')
    expect(request.method).toBe('DELETE')
  })

  it('deletes a key list with S3 DeleteObjects, not key.split on the array', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const keys = [
      'manga/m/chapters/c/pages/1.webp',
      'manga/m/chapters/c/pages/2.webp'
    ]
    await binding().delete(keys)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const request = requestOf(fetchMock.mock.calls[0] as unknown[])
    expect(request.url).toContain('/skald-scan-prod-manga?delete')
    expect(request.method).toBe('POST')

    const body = await request.clone().text()
    for (const key of keys) {
      expect(body).toContain(`<Key>${xmlEscape(key)}</Key>`)
    }
    expect(body).not.toContain('[object Array]')
    expect(request.headers.get('Content-MD5')).toBe(
      createHash('md5').update(body).digest('base64')
    )
  })
})
