import { manga, mangaSources } from '@skald-scan/shared'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  backfillMangaDescription,
  resolveMangaDescription
} from '../../../utils/resolve-manga-description'
import {
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

/**
 * Pull synopsis / credits from translations or the primary linked source.
 */
export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const mangaRow = await db.select({
    id: manga.id,
    description: manga.description,
    author: manga.author,
    artist: manga.artist
  })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const sourceRow = await db.select({
    sourceId: mangaSources.sourceId
  })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(asc(mangaSources.syncPriority))
    .get()

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'No linked source to refresh from' })
  }

  const resolved = await resolveMangaDescription(db, mangaId, 'en', mangaRow)

  if (!resolved.description?.trim() && !resolved.author?.trim() && !resolved.artist?.trim()) {
    throw createError({
      statusCode: 422,
      statusMessage: `Source "${sourceRow.sourceId}" returned no synopsis or credits`
    })
  }

  const persisted = await backfillMangaDescription(db, mangaId, resolved)

  return {
    sourceId: sourceRow.sourceId,
    description: resolved.description,
    author: resolved.author,
    artist: resolved.artist,
    persisted,
    source: resolved.source
  }
})
