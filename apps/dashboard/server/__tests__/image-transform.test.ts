import { describe, expect, it, vi } from 'vitest'

import { storePageVariants } from '../utils/image-transform'

import { createMockR2 } from './fixtures'

describe('storePageVariants', () => {
  it('stores original and generated variants when IMAGES binding is present', async () => {
    const storage = createMockR2()
    const variantBytes = new Uint8Array([9, 9, 9]).buffer

    const images = {
      input: vi.fn(() => ({
        transform: vi.fn(() => ({
          output: vi.fn().mockResolvedValue({
            response: () => new Response(variantBytes),
          }),
        })),
      })),
    }

    await storePageVariants(
      { STORAGE: storage, IMAGES: images },
      'manga/m1/chapters/c1/pages/1.webp',
      new Uint8Array([1, 2, 3]).buffer,
      'image/webp',
      [400, 800]
    )

    expect(storage.put).toHaveBeenCalledTimes(3)
    expect(images.input).toHaveBeenCalledTimes(2)
  })

  it('stores only the original when IMAGES binding is absent', async () => {
    const storage = createMockR2()

    await storePageVariants(
      { STORAGE: storage },
      'manga/m1/chapters/c1/pages/1.webp',
      new Uint8Array([1, 2, 3]).buffer,
      'image/webp',
      [400]
    )

    expect(storage.put).toHaveBeenCalledTimes(1)
  })
})
