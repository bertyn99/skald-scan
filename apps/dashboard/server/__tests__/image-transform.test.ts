import { describe, expect, it, vi } from 'vitest'

import { storePageVariants } from '../utils/image-transform'

import { createMockR2 } from './fixtures'

const mockTransformImageWidth = vi.hoisted(() =>
  vi.fn(async () => new Uint8Array([9, 9, 9]).buffer)
)

vi.mock('../utils/image-sharp', () => ({
  sharp: vi.fn(),
  transformImageWidth: mockTransformImageWidth,
  sniffImageContentType: vi.fn(),
}))

describe('storePageVariants', () => {
  it('stores original and generated WebP variants via jSquash pipeline', async () => {
    const storage = createMockR2()

    await storePageVariants(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      new Uint8Array([1, 2, 3]).buffer,
      'image/webp',
      [400, 800]
    )

    expect(storage.put).toHaveBeenCalledTimes(3)
    expect(mockTransformImageWidth).toHaveBeenCalledTimes(2)
    expect(mockTransformImageWidth).toHaveBeenCalledWith(
      expect.any(ArrayBuffer),
      400,
      'image/webp'
    )
    expect(mockTransformImageWidth).toHaveBeenCalledWith(
      expect.any(ArrayBuffer),
      800,
      'image/webp'
    )
  })
})
