import { describe, expect, it } from 'vitest'

import { encodeJsquashNode, warmNodeJsquash } from '../encode-jsquash-node.ts'
import { isNodeJsquashReady } from '../jsquash-init-node.ts'
import { INGEST_WEBP_METHOD, INGEST_WEBP_QUALITY } from '../utils/store-ingested-page.ts'

function oneByOnePng(): ArrayBuffer {
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

describe('encodeJsquashNode', () => {
  it('keeps ingest WebP q80 method 6', () => {
    expect(INGEST_WEBP_QUALITY).toBe(80)
    expect(INGEST_WEBP_METHOD).toBe(6)
  })

  it('warms codecs without decoding a dummy PNG', async () => {
    await warmNodeJsquash()
    expect(isNodeJsquashReady()).toBe(true)
  })

  it('keeps compiled codecs ready after a successful encode', async () => {
    await encodeJsquashNode(oneByOnePng(), 'image/png')
    expect(isNodeJsquashReady()).toBe(true)
    const encoded = await encodeJsquashNode(oneByOnePng(), 'image/png')
    expect(encoded.contentType).toBe('image/webp')
    const view = new Uint8Array(encoded.bytes)
    expect(view[8]).toBe(0x57)
    expect(view[9]).toBe(0x45)
    expect(view[10]).toBe(0x42)
    expect(view[11]).toBe(0x50)
    expect(isNodeJsquashReady()).toBe(true)
  })

  it('rejects HTML instead of storing it as a page', async () => {
    const html = new TextEncoder().encode('<!DOCTYPE html><title>404 | Weeb Central</title>').buffer
    await expect(encodeJsquashNode(html, 'text/html')).rejects.toThrow(/not an image/i)
  })
})
