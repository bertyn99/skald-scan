import { SyncStatus } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { findSourceSyncRow, updateSourceRowById } from '../../../../../queries/sources'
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

  const sourceRow = await findSourceSyncRow(db, mangaId, sourceRowId)

  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'Source row not found' })
  }

  const jobId = crypto.randomUUID()

  const oldSyncStatus = sourceRow.syncStatus
  await updateSourceRowById(db, sourceRow.id, { syncStatus: SyncStatus.Syncing, lastError: null })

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
    await updateSourceRowById(db, sourceRow.id, { syncStatus: oldSyncStatus })
    throw createError({ statusCode: 500, statusMessage: 'Failed to queue sync job' })
  }

  return { jobId }
})
