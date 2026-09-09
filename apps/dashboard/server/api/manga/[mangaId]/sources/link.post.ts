import { createError, defineEventHandler } from 'h3'

import { findLiveMangaId } from '../../../../queries/manga'

import { linkMangaSource } from '../../../../services/link-manga-source'
import { isContentSource } from '../../../../utils/sources'
import {
  readValidatedBody,
  requireEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../utils/storage'
import { linkSourceBodySchema } from '../../../../schemas/body'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const { sourceId, sourceMangaId } = await readValidatedBody(event, linkSourceBodySchema)

  if (!isContentSource(sourceId)) {
    throw createError({
      statusCode: 400,
      statusMessage: `Source "${sourceId}" does not support chapter sync`
    })
  }

  const db = useDrizzle(event)

  const mangaRow = await findLiveMangaId(db, mangaId)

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
