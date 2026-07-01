import { manga, mangaSources, SyncStatus } from '@skald-scan/shared'
import { eq, and, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getDatabaseFromEvent,
  getPrimarySourceRow,
  useDrizzle,
  getStorageFromEvent,
  getSyncQueueFromEvent,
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

  const record = await db.select({
    id: manga.id
  })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()

  if (!record) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const sourceRow = await getPrimarySourceRow(db, mangaId)
  if (!sourceRow) {
    throw createError({ statusCode: 400, statusMessage: 'No source linked to this manga' })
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
