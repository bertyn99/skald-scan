import { createError, defineEventHandler } from 'h3'

import { findLiveMangaId } from '../../../queries/manga'

import {
  useDrizzle,
  readEventParam,
  requireAdminRole
} from '../../../utils/storage'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const mangaRow = await findLiveMangaId(db, mangaId)

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const jobId = crypto.randomUUID()

  await dispatchSyncQueueMessage(
    getSyncQueueRuntimeEnvFromEvent(event),
    {
      type: 'resolve-fallback',
      jobId,
      mangaId
    }
  )

  return { jobId }
})
