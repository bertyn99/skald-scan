import { mangaSources, SyncStatus } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../../utils/storage'
import { logger } from '../../../../../utils/logger'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../../../utils/sync-queue'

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
    mangaId: mangaSources.mangaId,
    syncStatus: mangaSources.syncStatus
  })
    .from(mangaSources)
    .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    .get()

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'Source row not found' })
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
    logger.error('Source sync dispatch failed', {
      mangaId,
      sourceRowId,
      error: error instanceof Error ? error.message : String(error)
    })
    await db.update(mangaSources)
      .set({ syncStatus: oldSyncStatus })
      .where(eq(mangaSources.id, sourceRow.id))
    throw createError({ statusCode: 500, statusMessage: 'Failed to queue sync job' })
  }

  return { jobId }
})
