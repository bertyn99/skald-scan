import { buildVariantR2Key } from '@skald-scan/shared'

import type { StorageBucketBinding } from './storage'

export const DEFAULT_PAGE_VARIANT_WIDTHS = [400, 800] as const

export type ImagesBinding = {
  input: (body: ArrayBuffer | ReadableStream) => {
    transform: (options: { width: number, format?: string }) => {
      output: (options?: { format?: string }) => Promise<{ response: () => Response }>
    }
  }
}

export async function transformImageWidth(
  images: ImagesBinding,
  bytes: ArrayBuffer,
  width: number
): Promise<ArrayBuffer> {
  const result = await images
    .input(bytes)
    .transform({ width, format: 'webp' })
    .output({ format: 'image/webp' })

  return result.response().arrayBuffer()
}

export async function storePageVariants(
  env: {
    STORAGE: StorageBucketBinding
    IMAGES?: ImagesBinding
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

  if (!env.IMAGES) {
    return
  }

  for (const width of widths) {
    const variantBytes = await transformImageWidth(env.IMAGES, originalBytes, width)
    await env.STORAGE.put(buildVariantR2Key(baseKey, width), variantBytes, {
      httpMetadata: {
        contentType: 'image/webp',
        cacheControl,
      },
    })
  }
}
