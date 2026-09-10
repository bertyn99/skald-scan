import { isImageCodecFallbackError, sharp, sniffImageContentType } from './utils/image-sharp.ts'
import {
  INGEST_WEBP_METHOD,
  INGEST_WEBP_QUALITY,
  type EncodedIngestPage
} from './utils/store-ingested-page.ts'

/**
 * Worker-only WebP encode (jSquash WASM). Do not import from the Node
 * Hono pull process — `?module` WASM is bundled by Alchemy, not tsx.
 */
export async function encodeJsquashPage(
  originalBytes: ArrayBuffer,
  contentType: string
): Promise<EncodedIngestPage> {
  const sniffed = sniffImageContentType(originalBytes)
  if (sniffed !== 'image/jpeg' && sniffed !== 'image/png' && sniffed !== 'image/webp') {
    throw new Error(`Source page is not an image (${contentType || 'unknown'})`)
  }

  try {
    const bytes = await sharp(originalBytes, { contentType: sniffed })
      .webp({ quality: INGEST_WEBP_QUALITY, method: INGEST_WEBP_METHOD })
      .toBuffer()
    return { bytes, contentType: 'image/webp' }
  } catch (error) {
    if (!isImageCodecFallbackError(error)) {
      throw error
    }
    return { bytes: originalBytes, contentType: sniffed }
  }
}
