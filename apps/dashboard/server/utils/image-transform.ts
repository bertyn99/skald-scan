import { buildVariantR2Key } from '@skald-scan/shared'

import { ImageDecodeLimitError, transformImageWidth } from './image-sharp'
import type { StorageBucketBinding } from './storage'

export const DEFAULT_PAGE_VARIANT_WIDTHS = [400, 800] as const

export async function storePageVariants(
  env: {
    STORAGE: StorageBucketBinding
  },
  baseKey: string,
  originalBytes: ArrayBuffer,
  contentType: string,
  widths: readonly number[] = DEFAULT_PAGE_VARIANT_WIDTHS
): Promise<void> {
  const cacheControl = 'public, max-age=31536000, immutable'

  await env.STORAGE.put(baseKey, originalBytes, {
    httpMetadata: {
      contentType,
      cacheControl,
    },
  })

  for (const width of widths) {
    try {
      const variantBytes = await transformImageWidth(originalBytes, width, contentType)
      await env.STORAGE.put(buildVariantR2Key(baseKey, width), variantBytes, {
        httpMetadata: {
          contentType: 'image/webp',
          cacheControl,
        },
      })
    } catch (error) {
      if (error instanceof ImageDecodeLimitError) {
        continue
      }
      throw error
    }
  }
}
