import { mediaCachePolicy } from './media-cache-policy.ts'
import { pageVariantR2Keys } from './page-r2-keys.ts'
import type { StorageBucketBinding } from './storage.ts'

const IMMUTABLE_CACHE = mediaCachePolicy('immutable-variant').cacheControl

/** Full-res ingest encode. Reader `?w=` sizes are generated on demand. */
export const INGEST_WEBP_QUALITY = 80
export const INGEST_WEBP_METHOD = 6

export type EncodedIngestPage = {
  bytes: ArrayBuffer
  contentType: string
}

export type EncodeIngestedPage = (
  originalBytes: ArrayBuffer,
  contentType: string
) => Promise<EncodedIngestPage>

export type StoredPageImage = {
  bytes: ArrayBuffer
  contentType: string
  byteLength: number
}

async function deletePageVariantObjects(
  storage: StorageBucketBinding,
  baseKey: string
): Promise<void> {
  if (!storage.delete) {
    return
  }
  const keys = pageVariantR2Keys(baseKey)
  await Promise.all(keys.map(key =>
    storage.delete!(key).catch(() => undefined)
  ))
}

/**
 * Encode one page to full-res WebP and put that object in R2.
 * Width variants are not written — reader `?w=` encodes on demand.
 * Leftover `_400w` / `_800w` keys from older ingest are deleted.
 */
export async function storeIngestedPage(
  env: {
    STORAGE: StorageBucketBinding
    encodeIngestedPage?: EncodeIngestedPage
  },
  baseKey: string,
  originalBytes: ArrayBuffer,
  contentType: string
): Promise<StoredPageImage> {
  const cacheControl = IMMUTABLE_CACHE
  let storedBytes = originalBytes
  let storedType = contentType

  const encode = env.encodeIngestedPage
  if (!encode) {
    throw new Error(`Missing encodeIngestedPage for ${baseKey}`)
  }
  const encoded = await encode(originalBytes, contentType)
  storedBytes = encoded.bytes
  storedType = encoded.contentType

  await env.STORAGE.put(baseKey, storedBytes, {
    httpMetadata: {
      contentType: storedType,
      cacheControl
    }
  })

  await deletePageVariantObjects(env.STORAGE, baseKey)

  return {
    bytes: storedBytes,
    contentType: storedType,
    byteLength: storedBytes.byteLength
  }
}
