import { describe, expect, it, vi, beforeEach } from 'vitest'

import { INGEST_WEBP_METHOD, INGEST_WEBP_QUALITY } from '@skald-scan/shared'

import { storeIngestedPage, pageVariantR2Keys } from '../utils/media-image'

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
  ImageDecodeLimitError: class ImageDecodeLimitError extends Error {},
  isImageCodecFallbackError: (error: unknown) => {
    if (!(error instanceof Error)) {
      return false
    }
    return error.name === 'ImageDecodeLimitError'
      || error.name === 'RuntimeError'
      || error.message === 'unreachable'
      || /encoding error/i.test(error.message)
      || /decoding error/i.test(error.message)
  }
}))

describe('storeIngestedPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists every allowlisted width/quality object next to a page key', () => {
    const keys = pageVariantR2Keys('manga/m/chapters/c/pages/1.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_400w.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_800w.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_1200w.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_800w_q70.webp')
    expect(keys).toContain('manga/m/chapters/c/pages/1_800w_q90.webp')
    expect(keys).toHaveLength(15)
  })

  it('stores a single full-res WebP at q76 method 6', async () => {
    const storage = createMockR2()
    const source = new Uint8Array([1, 2, 3]).buffer

    const stored = await storeIngestedPage(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      source,
      'image/jpeg'
    )

    expect(mockSharp).toHaveBeenCalledWith(source, { contentType: 'image/jpeg' })
    expect(mockSharp.pipeline.webp).toHaveBeenCalledWith({
      quality: INGEST_WEBP_QUALITY,
      method: INGEST_WEBP_METHOD
    })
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

  it('stores the original when the WASM encoder traps', async () => {
    mockSharp.pipeline.toBuffer.mockRejectedValueOnce(
      Object.assign(new Error('unreachable'), { name: 'RuntimeError' })
    )
    const storage = createMockR2()
    const source = new Uint8Array([1, 2, 3]).buffer

    const stored = await storeIngestedPage(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      source,
      'image/jpeg'
    )

    expect(storage.put).toHaveBeenCalledWith(
      'manga/m1/chapters/c1/pages/1.webp',
      source,
      expect.objectContaining({
        httpMetadata: expect.objectContaining({ contentType: 'image/jpeg' })
      })
    )
    expect(stored.contentType).toBe('image/jpeg')
    expect(stored.byteLength).toBe(3)
  })

  it('stores the original when jSquash returns Encoding error', async () => {
    mockSharp.pipeline.toBuffer.mockRejectedValueOnce(new Error('Encoding error.'))
    const storage = createMockR2()
    const source = new Uint8Array([1, 2, 3]).buffer

    const stored = await storeIngestedPage(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      source,
      'image/jpeg'
    )

    expect(stored.contentType).toBe('image/jpeg')
    expect(stored.byteLength).toBe(3)
  })

  it('does not write width variants at ingest', async () => {
    const storage = createMockR2()

    await storeIngestedPage(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      new Uint8Array([1, 2, 3]).buffer,
      'image/jpeg'
    )

    expect(storage.put).toHaveBeenCalledTimes(1)
    expect(mockTransformImageWidth).not.toHaveBeenCalled()
  })
})
