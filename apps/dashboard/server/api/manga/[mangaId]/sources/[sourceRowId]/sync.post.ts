import { mangaSources, SyncStatus } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  getSyncQueueFromEvent,
  useDrizzle,
  readEventParam,
  requireAdminRole
} from '../../../../../utils/storage'
import { dispatchSyncQueueMessage } from '../../../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const sourceRowId = readEventParam(event, 'sourceRowId')
  if (!sourceRowId) {
    throw createError({ statusCode: 400, statusMessage: 'sourceRowId is required' })
  }

  const db = useDrizzle(event)

  const sourceRow = await db.select({
    id: mangaSources.id,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId,
    mangaId: mangaSources.mangaId
  })
    .from(mangaSources)
    .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    .get()

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'Source row not found' })
  }

  const jobId = crypto.randomUUID()

  await db.update(mangaSources)
    .set({ syncStatus: SyncStatus.Syncing, lastError: null })
    .where(eq(mangaSources.id, sourceRow.id))

  await dispatchSyncQueueMessage(
    {
      DB: getDatabaseFromEvent(event),
      STORAGE: getStorageFromEvent(event),
      SYNC_QUEUE: getSyncQueueFromEvent(event)
    },
    {
      type: 'sync-chapters',
      jobId,
      mangaId,
      sourceId: sourceRow.sourceId,
      sourceMangaId: sourceRow.sourceMangaId
    }
  )

  return { jobId }
})
