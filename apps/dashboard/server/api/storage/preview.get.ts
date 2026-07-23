import { createError, defineEventHandler } from 'h3'

import { serveMediaOrThrow } from '../../utils/media-cdn'
import {
  getStorageFromEvent,
  readEventQuery,
  requireAdminRole
} from '../../utils/storage'

type PreviewQuery = {
  key?: string
  w?: number | string
  q?: number | string
  f?: string
  fit?: string
}

const IMAGE_EXTENSIONS = ['.webp', '.jpg', '.jpeg', '.png', '.gif', '.avif']

function assertSafeStorageKey(key: string): void {
  if (key.includes('..') || key.startsWith('/') || key.includes('\\')) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid storage key' })
  }
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const query = readEventQuery(event) as PreviewQuery
  const key = query.key?.trim()

  if (!key) {
    throw createError({ statusCode: 400, statusMessage: 'key query parameter is required' })
  }

  assertSafeStorageKey(key)

  const lowerKey = key.toLowerCase()
  const isImage = IMAGE_EXTENSIONS.some(ext => lowerKey.endsWith(ext))
  if (!isImage) {
    throw createError({ statusCode: 400, statusMessage: 'key does not point to a supported image type' })
  }

  const storage = getStorageFromEvent(event)
  return serveMediaOrThrow(storage, key, query, event, 'Object not found in storage', {
    edgeCache: false,
  })
})
