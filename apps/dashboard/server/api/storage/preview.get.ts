import { createError, defineEventHandler } from 'h3'

import {
  getStorageFromEvent,
  readEventQuery,
  requireAdminRole
} from '../../utils/storage'
import { buildVariantR2Key, imageResponseHeaders } from '../../utils/image-optimization'

type PreviewQuery = {
  key?: string
  w?: number | string
}

const IMAGE_EXTENSIONS = ['.webp', '.jpg', '.jpeg', '.png', '.gif', '.avif']
const VALID_VARIANT_WIDTHS = [400, 800]

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const query = readEventQuery(event) as PreviewQuery
  const key = query.key?.trim()

  if (!key) {
    throw createError({ statusCode: 400, statusMessage: 'key query parameter is required' })
  }

  const lowerKey = key.toLowerCase()
  const isImage = IMAGE_EXTENSIONS.some(ext => lowerKey.endsWith(ext))
  if (!isImage) {
    throw createError({ statusCode: 400, statusMessage: 'key does not point to a supported image type' })
  }

  const requestedWidth = typeof query.w === 'string' ? Number.parseInt(query.w, 10) : query.w
  const variantWidth = typeof requestedWidth === 'number' && VALID_VARIANT_WIDTHS.includes(requestedWidth)
    ? requestedWidth
    : undefined

  const storage = getStorageFromEvent(event)

  if (variantWidth) {
    const variantKey = buildVariantR2Key(key, variantWidth)
    const variant = await storage.get(variantKey)
    if (variant?.body) {
      return new Response(variant.body, {
        status: 200,
        headers: imageResponseHeaders()
      })
    }
  }

  const object = await storage.get(key)
  if (!object?.body) {
    throw createError({ statusCode: 404, statusMessage: 'Object not found in storage' })
  }

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': 'public, max-age=31536000, immutable',
      ...(object.httpEtag ? { ETag: object.httpEtag } : {})
    }
  })
})
