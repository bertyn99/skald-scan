import { createError, defineEventHandler, getQuery } from 'h3'

import { getMangaCoverUrl, updateMangaCoverUrl } from '../../../queries/manga'

import { assertMangaReadable } from '../../../utils/catalog-visibility'
import {
  canonicalCoverApiPath,
  externalCoverResponseHeaders,
  fetchExternalCover,
  mirrorCoverToR2
} from '../../../utils/cover'
import { serveMediaOrThrow } from '../../../utils/media-cdn'
import { isAllowedExternalCoverUrl } from '../../../utils/media-ssrf'
import {
  buildCoverR2Key,
  getStorageFromEvent,
  readEventParam,
  useDrizzle
} from '../../../utils/storage'

function isNotFoundError(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === 'object'
    && 'statusCode' in error
    && (error as { statusCode: number }).statusCode === 404
  )
}

export default defineEventHandler(async (event) => {
  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  await assertMangaReadable(event, mangaId)

  const query = getQuery(event)
  const storage = getStorageFromEvent(event)
  const coverKey = buildCoverR2Key(mangaId)

  try {
    return await serveMediaOrThrow(
      storage,
      coverKey,
      query,
      event,
      'Cover image not found'
    )
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw error
    }
  }

  const db = useDrizzle(event)
  const coverUrl = await getMangaCoverUrl(db, mangaId)

  if (coverUrl && isAllowedExternalCoverUrl(coverUrl)) {
    const mirrored = await mirrorCoverToR2(storage, mangaId, coverUrl)
    if (mirrored) {
      await updateMangaCoverUrl(db, mangaId, canonicalCoverApiPath(mangaId))
      return serveMediaOrThrow(
        storage,
        coverKey,
        query,
        event,
        'Cover image not found'
      )
    }

    const proxied = await fetchExternalCover(coverUrl, 'library')
    if (!proxied.ok) {
      throw createError({ statusCode: 404, statusMessage: 'Cover image not found' })
    }

    return new Response(proxied.body, {
      status: 200,
      headers: externalCoverResponseHeaders(
        proxied.headers.get('content-type') ?? 'image/jpeg',
        coverUrl,
        'library'
      )
    })
  }

  throw createError({ statusCode: 404, statusMessage: 'Cover image not found' })
})
