import { createError, defineEventHandler } from 'h3'

import { getMangaCreditsRow } from '../../../queries/manga'
import { findHighestPrioritySourceId } from '../../../queries/sources'
import {
  backfillMangaDescription,
  resolveMangaDescription
} from '../../../utils/resolve-manga-description'
import {
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const mangaRow = await getMangaCreditsRow(db, mangaId)

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const sourceRow = await findHighestPrioritySourceId(db, mangaId)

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
