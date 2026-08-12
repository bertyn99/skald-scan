import { manga } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
import { createError, defineEventHandler, getQuery } from 'h3'

import {
  canonicalCoverApiPath,
  externalCoverResponseHeaders,
  fetchExternalCover,
  isAllowedExternalCoverUrl,
  mirrorCoverToR2
} from '../../../utils/cover'
import { assertMangaReadable } from '../../../utils/catalog-visibility'
import { MediaCdnQueryError } from '../../../utils/image-optimization'
import { serveMediaImageFromR2 } from '../../../utils/media-image'
import { mediaCdnServeOptions } from '../../../utils/media-cdn'
import { withMediaEdgeCache } from '../../../utils/media-cdn-edge-cache'
import {
  buildCoverR2Key,
  getStorageFromEvent,
  readEventParam,
  useDrizzle
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  await assertMangaReadable(event, mangaId)

  const query = getQuery(event)
  const storage = getStorageFromEvent(event)
  const coverKey = buildCoverR2Key(mangaId)
  const serveOpts = mediaCdnServeOptions(event)

  const tryServe = async (): Promise<Response | null> => {
    try {
      return await serveMediaImageFromR2(storage, coverKey, query, serveOpts)
    } catch (error) {
      if (error instanceof MediaCdnQueryError) {
        throw createError({ statusCode: error.statusCode, statusMessage: error.message })
      }
      if (
        error
        && typeof error === 'object'
        && 'statusCode' in error
        && (error as { statusCode: number }).statusCode === 429
      ) {
        throw createError({
          statusCode: 429,
          statusMessage: (error as { statusMessage?: string }).statusMessage ?? 'Too many requests'
        })
      }
      throw error
    }
  }

  let served = await withMediaEdgeCache(event, () => tryServe())
  if (served) {
    return served
  }

  const db = useDrizzle(event)
  const record = await db.select({ coverUrl: manga.coverUrl })
    .from(manga)
    .where(eq(manga.id, mangaId))
    .get()

  if (record?.coverUrl && isAllowedExternalCoverUrl(record.coverUrl)) {
    const mirrored = await mirrorCoverToR2(storage, mangaId, record.coverUrl)
    if (mirrored) {
      await db.update(manga)
        .set({ coverUrl: canonicalCoverApiPath(mangaId) })
        .where(eq(manga.id, mangaId))
      served = await withMediaEdgeCache(event, () => tryServe())
      if (served) {
        return served
      }
    } else {
      const proxied = await fetchExternalCover(record.coverUrl, 'library')
      if (!proxied.ok) {
        throw createError({ statusCode: 404, statusMessage: 'Cover image not found' })
      }

      return new Response(proxied.body, {
        status: 200,
        headers: externalCoverResponseHeaders(
          proxied.headers.get('content-type') ?? 'image/jpeg',
          record.coverUrl,
          'library'
        )
      })
    }
  }

  throw createError({ statusCode: 404, statusMessage: 'Cover image not found' })
})
