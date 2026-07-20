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
import { buildResizeOptions, buildVariantR2Key, imageResponseHeaders } from '../../../utils/image-optimization'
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

  const query = getQuery(event)
  const resizeOpts = buildResizeOptions(query.w)

  const storage = getStorageFromEvent(event)
  const coverKey = buildCoverR2Key(mangaId)

  let objectKey = coverKey
  if (resizeOpts) {
    const variantKey = buildVariantR2Key(coverKey, resizeOpts.width!)
    const variant = await storage.get(variantKey)
    if (variant?.body) {
      return new Response(variant.body, {
        status: 200,
        headers: imageResponseHeaders()
      })
    }
    objectKey = coverKey
  }

  let object = await storage.get(objectKey)
  if (!object?.body) {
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
        object = await storage.get(objectKey)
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

    if (!object?.body) {
      throw createError({ statusCode: 404, statusMessage: 'Cover image not found' })
    }
  }

  if (resizeOpts && object.httpMetadata?.contentType !== 'image/webp') {
    const arrayBuf = await new Response(object.body).arrayBuffer()
    await storage.put(buildVariantR2Key(coverKey, resizeOpts.width!), arrayBuf, {
      httpMetadata: { contentType: 'image/webp' }
    })

    return new Response(arrayBuf, {
      status: 200,
      headers: imageResponseHeaders()
    })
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
