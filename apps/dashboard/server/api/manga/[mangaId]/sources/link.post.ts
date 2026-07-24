import { FULL_SOURCE_IDS, manga } from '@skald-scan/shared'
import { and, eq, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { linkMangaSource } from '../../../../services/link-manga-source'
import { getSource } from '../../../../utils/sources'
import {
  readEventBody,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../utils/storage'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const body = await readEventBody<{ sourceId?: string, sourceMangaId?: string }>(event)
  const sourceId = body?.sourceId?.trim()
  const sourceMangaId = body?.sourceMangaId?.trim()

  if (!sourceId) {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }
  if (!sourceMangaId) {
    throw createError({ statusCode: 400, statusMessage: 'sourceMangaId is required' })
  }

  if (!FULL_SOURCE_IDS.has(sourceId)) {
    throw createError({
      statusCode: 400,
      statusMessage: `Source "${sourceId}" does not support chapter sync`
    })
  }

  getSource(sourceId)

  const db = useDrizzle(event)

  const mangaRow = await db.select({ id: manga.id })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  try {
    const result = await linkMangaSource(db, getSyncQueueRuntimeEnvFromEvent(event), {
      mangaId,
      sourceId,
      sourceMangaId
    })

    return {
      sourceRowId: result.sourceRowId,
      syncJobId: result.syncJobId
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.startsWith('Source already linked')) {
      throw createError({ statusCode: 409, statusMessage: message })
    }
    throw error
  }
})
