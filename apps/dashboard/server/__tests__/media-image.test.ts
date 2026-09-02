import { describe, expect, it, vi } from 'vitest'

import { renderMediaResize, serveMediaImageFromR2 } from '../utils/media-image'

import { createMockR2 } from './fixtures'

const mockToBuffer = vi.hoisted(() =>
  vi.fn(async () => new Uint8Array([0x77, 0x65, 0x62]).buffer)
)

vi.mock('../utils/image-sharp', () => ({
  sharp: vi.fn(() => ({
    resize: vi.fn().mockReturnThis(),
    webp: vi.fn().mockReturnThis(),
    toBuffer: mockToBuffer
  })),
  sniffImageContentType: vi.fn(),
  transformImageWidth: vi.fn(),
  isImageCodecFallbackError: () => false
}))

describe('serveMediaImageFromR2', () => {
  it('returns cached variant when present', async () => {
    const storage = createMockR2({
      'manga/m1/chapters/c1/pages/1_800w.webp': {
        body: new Uint8Array([8, 0, 0]).buffer,
        httpMetadata: { contentType: 'image/webp' }
      }
    })

    const response = await serveMediaImageFromR2(
      storage,
      'manga/m1/chapters/c1/pages/1.webp',
      { w: '800' }
    )

    expect(response).toBeInstanceOf(Response)
    expect(response?.headers.get('Content-Type')).toBe('image/webp')
    expect(mockToBuffer).not.toHaveBeenCalled()
  })

  it('transforms original on demand when variant is missing', async () => {
    const original = new Uint8Array([1, 2, 3]).buffer
    const storage = createMockR2({
      'manga/m1/chapters/c1/pages/1.webp': {
        body: original,
        httpMetadata: { contentType: 'image/webp' }
      }
    })

    const response = await serveMediaImageFromR2(
      storage,
      'manga/m1/chapters/c1/pages/1.webp',
      { w: '1200' }
    )

    expect(response).toBeInstanceOf(Response)
    expect(mockToBuffer).toHaveBeenCalled()
    expect(storage.put).not.toHaveBeenCalled()
  })

  it('writes a variant only when cacheVariant is opted in', async () => {
    const original = new Uint8Array([1, 2, 3]).buffer
    const storage = createMockR2({
      'manga/m1/chapters/c1/pages/1.webp': {
        body: original,
        httpMetadata: { contentType: 'image/webp' }
      }
    })

    await serveMediaImageFromR2(
      storage,
      'manga/m1/chapters/c1/pages/1.webp',
      { w: '800' },
      { cacheVariant: true }
    )

    expect(storage.put).toHaveBeenCalledWith(
      'manga/m1/chapters/c1/pages/1_800w.webp',
      expect.any(ArrayBuffer),
      expect.objectContaining({
        httpMetadata: expect.objectContaining({ contentType: 'image/webp' })
      })
    )
  })
})

describe('renderMediaResize', () => {
  it('uses sharp-style chaining for resize options', async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer
    await renderMediaResize(bytes, 'image/png', {
      width: 800,
      fit: 'scale-down',
      format: 'webp',
      quality: 80
    })

    expect(mockToBuffer).toHaveBeenCalled()
  })
})
