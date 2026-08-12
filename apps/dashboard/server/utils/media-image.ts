import {
  buildMediaVariantR2Key,
  DEFAULT_QUALITY,
  imageResponseHeaders,
  parseMediaCdnQuery,
  type MediaCdnQuery,
  type ResizeOptions
} from './image-optimization'
import { sharp, ImageDecodeLimitError, type SharpResizeOptions } from './image-sharp'
import type { CacheKvBinding, StorageBucketBinding } from './storage'
import {
  assertMediaTransformAllowed,
  createMediaTransformRateLimitStore
} from './media-cdn-rate-limit'

type StoredObjectBody = ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView

export type StoredImageObject = {
  body?: StoredObjectBody | null
  httpEtag?: string
  httpMetadata?: { contentType?: string }
}

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'

const sharpResizeFromFit = (fit: ResizeOptions['fit']): SharpResizeOptions => {
  switch (fit) {
    case 'scale-down':
      return { fit: 'inside', withoutEnlargement: true }
    default: {
      const _exhaustive: never = fit
      return _exhaustive
    }
  }
}

/** Sharp-style pipeline for allowlisted media CDN transforms (jSquash under the hood). */
export async function renderMediaResize(
  bytes: ArrayBuffer,
  contentType: string | undefined,
  resizeOpts: ResizeOptions
): Promise<ArrayBuffer> {
  const quality = resizeOpts.quality ?? DEFAULT_QUALITY
  let pipeline = sharp(bytes, { contentType })

  pipeline = pipeline.resize(
    resizeOpts.width,
    resizeOpts.height,
    sharpResizeFromFit(resizeOpts.fit)
  )

  if (resizeOpts.format === 'webp') {
    pipeline = pipeline.webp({ quality })
  }

  return pipeline.toBuffer()
}

const readBodyBytes = async (body: StoredObjectBody): Promise<ArrayBuffer> => {
  if (body instanceof ArrayBuffer) {
    return body
  }
  if (ArrayBuffer.isView(body)) {
    const view = body
    const copy = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)
    return copy instanceof ArrayBuffer ? copy : new Uint8Array(copy).buffer
  }
  return new Response(body).arrayBuffer()
}

const originalImageResponse = (object: StoredImageObject, bytes: ArrayBuffer): Response => {
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': IMMUTABLE_CACHE,
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      ...(object.httpEtag ? { ETag: object.httpEtag } : {}),
    },
  })
}

export type ServeMediaImageOptions = {
  /** Write transformed bytes to R2 after on-demand resize (default true). */
  cacheVariant?: boolean
  /** Client key for transform rate limiting (IP). Required for on-demand transforms when CACHE is set. */
  clientKey?: string
  /** Optional KV used to rate-limit CPU-heavy transform misses. */
  cacheKv?: CacheKvBinding
}

/**
 * Serve an image from R2, applying Sharp-style transforms when IPX-style `?w=` is present.
 * Tries pre-generated / cached variant keys first, then transforms from the original.
 */
export async function serveMediaImageFromR2(
  storage: StorageBucketBinding,
  objectKey: string,
  query: MediaCdnQuery,
  options: ServeMediaImageOptions = {}
): Promise<Response | null> {
  const cacheVariant = options.cacheVariant !== false
  const resizeOpts = parseMediaCdnQuery(query)

  if (resizeOpts) {
    const variantKey = buildMediaVariantR2Key(
      objectKey,
      resizeOpts.width,
      resizeOpts.quality
    )
    const variant = await storage.get(variantKey)
    if (variant?.body) {
      return new Response(variant.body, {
        status: 200,
        headers: imageResponseHeaders(),
      })
    }
  }

  const object = await storage.get(objectKey)
  if (!object?.body) {
    return null
  }

  const originalBytes = await readBodyBytes(object.body as StoredObjectBody)

  if (!resizeOpts) {
    return originalImageResponse(object, originalBytes)
  }

  const rateLimitStore = createMediaTransformRateLimitStore(options.cacheKv)
  await assertMediaTransformAllowed(rateLimitStore, options.clientKey ?? 'anonymous')

  let transformed: ArrayBuffer
  try {
    transformed = await renderMediaResize(
      originalBytes,
      object.httpMetadata?.contentType,
      resizeOpts
    )
  } catch (error) {
    if (error instanceof ImageDecodeLimitError) {
      return originalImageResponse(object, originalBytes)
    }
    throw error
  }

  if (cacheVariant) {
    await storage.put(
      buildMediaVariantR2Key(objectKey, resizeOpts.width, resizeOpts.quality),
      transformed,
      {
        httpMetadata: {
          contentType: 'image/webp',
          cacheControl: IMMUTABLE_CACHE,
        },
      }
    )
  }

  return new Response(transformed, {
    status: 200,
    headers: imageResponseHeaders(),
  })
}
