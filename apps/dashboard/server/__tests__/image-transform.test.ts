import { describe, expect, it, vi, beforeEach } from 'vitest'

import { storePageVariants, pageVariantR2Keys } from '../utils/media-image'

import { createMockR2 } from './fixtures'

const mockTransformImageWidth = vi.hoisted(() =>
  vi.fn(async () => new Uint8Array([9, 9, 9]).buffer)
)

const mockSharp = vi.hoisted(() => {
  const encoded = new Uint8Array([7, 7, 7, 7]).buffer
  const pipeline = {
    webp: vi.fn(() => pipeline),
    toBuffer: vi.fn(async () => encoded)
  }
  return Object.assign(vi.fn(() => pipeline), { pipeline, encoded })
})

vi.mock('../utils/image-sharp', () => ({
  sharp: mockSharp,
  transformImageWidth: mockTransformImageWidth,
  sniffImageContentType: vi.fn(),
  ImageDecodeLimitError: class ImageDecodeLimitError extends Error {}
}))

describe('storePageVariants', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists every allowlisted width/quality object next to a page key', () => {
    const keys = pageVariantR2Keys('manga/m/chapters/c/pages/1.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_400w.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_800w.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_1200w.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_800w_q90.webp')
    expect(keys).toHaveLength(15)
  })

  it('stores a single full-res WebP at q82 method 6', async () => {
    const storage = createMockR2()
    const source = new Uint8Array([1, 2, 3]).buffer

    const stored = await storePageVariants(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      source,
      'image/jpeg'
    )

    expect(mockSharp).toHaveBeenCalledWith(source, { contentType: 'image/jpeg' })
    expect(mockSharp.pipeline.webp).toHaveBeenCalledWith({ quality: 82, method: 6 })
    expect(storage.put).toHaveBeenCalledTimes(1)
    expect(storage.put).toHaveBeenCalledWith(
      'manga/m1/chapters/c1/pages/1.webp',
      mockSharp.encoded,
      expect.objectContaining({
        httpMetadata: expect.objectContaining({ contentType: 'image/webp' })
      })
    )
    expect(mockTransformImageWidth).not.toHaveBeenCalled()
    expect(stored.byteLength).toBe(4)
    expect(stored.contentType).toBe('image/webp')
    expect(storage.delete).toHaveBeenCalledWith('manga/m1/chapters/c1/pages/1_400w.webp')
    expect(storage.delete).toHaveBeenCalledWith('manga/m1/chapters/c1/pages/1_800w.webp')
    expect(storage.delete).toHaveBeenCalledWith('manga/m1/chapters/c1/pages/1_1200w.webp')
    expect(storage.delete).toHaveBeenCalledWith('manga/m1/chapters/c1/pages/1_800w_q90.webp')
  })

  it('still writes optional width variants when requested', async () => {
    const storage = createMockR2()

    await storePageVariants(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      new Uint8Array([1, 2, 3]).buffer,
      'image/jpeg',
      [400, 800]
    )

    expect(storage.put).toHaveBeenCalledTimes(3)
    expect(mockTransformImageWidth).toHaveBeenCalledTimes(2)
  })
})
