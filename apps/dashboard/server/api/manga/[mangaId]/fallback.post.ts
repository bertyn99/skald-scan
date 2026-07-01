import { manga } from '@skald-scan/shared'
import { and, eq, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  getSyncQueueFromEvent,
  useDrizzle,
  readEventParam,
  requireAdminRole
} from '../../../utils/storage'
import { dispatchSyncQueueMessage } from '../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const mangaRow = await db.select({ id: manga.id })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const jobId = crypto.randomUUID()

  await dispatchSyncQueueMessage(
    {
      DB: getDatabaseFromEvent(event),
      STORAGE: getStorageFromEvent(event),
      SYNC_QUEUE: getSyncQueueFromEvent(event)
    },
    {
      type: 'resolve-fallback',
      jobId,
      mangaId
    }
  )

  return { jobId }
})
