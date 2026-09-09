import { createError, defineEventHandler } from 'h3'

import { serveMediaOrThrow } from '../../utils/media-cdn'
import {
  getStorageFromEvent,
  getValidatedQuery,
  requireAdminRole
} from '../../utils/storage'
import { storagePreviewQuerySchema } from '../../schemas/query'

const IMAGE_EXTENSIONS = ['.webp', '.jpg', '.jpeg', '.png', '.gif', '.avif']

function assertSafeStorageKey(key: string): void {
  if (key.includes('..') || key.startsWith('/') || key.includes('\\')) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid storage key' })
  }
}

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const query = await getValidatedQuery(event, storagePreviewQuerySchema)
  const key = query.key

  assertSafeStorageKey(key)

  const lowerKey = key.toLowerCase()
  const isImage = IMAGE_EXTENSIONS.some(ext => lowerKey.endsWith(ext))
  if (!isImage) {
    throw createError({ statusCode: 400, statusMessage: 'key does not point to a supported image type' })
  }

  const storage = getStorageFromEvent(event)
  return serveMediaOrThrow(storage, key, query, event, 'Object not found in storage', {
    edgeCache: false
  })
})
