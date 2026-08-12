import { manga, mangaSources, SyncStatus } from '@skald-scan/shared'
import { eq, and, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getPrimarySourceRow,
  useDrizzle,
  readEventParam,
  requireAdminRole
} from '../../../utils/storage'
import { logger } from '../../../utils/logger'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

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

  if (sourceRow.syncStatus === SyncStatus.Syncing) {
    throw createError({ statusCode: 409, statusMessage: 'Sync already in progress' })
  }

  const jobId = crypto.randomUUID()

  const oldSyncStatus = sourceRow.syncStatus
  await db.update(mangaSources)
    .set({ syncStatus: SyncStatus.Syncing, lastError: null })
    .where(eq(mangaSources.id, sourceRow.id))
  try {
    await dispatchSyncQueueMessage(
      getSyncQueueRuntimeEnvFromEvent(event),
      {
        type: 'sync-chapters',
        jobId,
        mangaId,
        sourceId: sourceRow.sourceId,
        sourceMangaId: sourceRow.sourceMangaId
      }
    )
  } catch (error) {
    logger.error('Sync dispatch failed', {
      mangaId,
      error: error instanceof Error ? error.message : String(error)
    })
    await db.update(mangaSources)
      .set({ syncStatus: oldSyncStatus })
      .where(eq(mangaSources.id, sourceRow.id))
    throw createError({ statusCode: 500, statusMessage: 'Failed to queue sync job' })
  }

  return { jobId }
})
