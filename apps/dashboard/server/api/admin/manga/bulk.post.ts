import { createError, defineEventHandler } from 'h3'

import { softDeleteMangaIds } from '../../../queries/manga'
import {
  markSourceSyncing,
  restoreSourceSyncPhase
} from '../../../utils/source-sync-phase'
import {
  getDatabaseFromEvent,
  getPrimarySourceRow,
  getStorageFromEvent,
  readValidatedBody,
  requireAdminRole,
  softDeleteMangaChapters,
  useDrizzle
} from '../../../utils/storage'
import { logger } from '../../../utils/logger'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import { invalidateCatalogListCache, invalidateEngagementCaches } from '../../../utils/nitro-cache'
import { bulkMangaBodySchema } from '../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const { action, mangaIds } = await readValidatedBody(event, bulkMangaBodySchema)

  const db = useDrizzle(event)

  switch (action) {
    case 'delete': {
      for (let i = 0; i < mangaIds.length; i += 50) {
        await softDeleteMangaIds(db, mangaIds.slice(i, i + 50))
      }

      const storage = getStorageFromEvent(event)
      const dbBinding = getDatabaseFromEvent(event)
      const { chapterIds } = await softDeleteMangaChapters({ STORAGE: storage, DB: dbBinding }, mangaIds)
      await invalidateCatalogListCache()
      await invalidateEngagementCaches()

      return { action, count: mangaIds.length, chaptersRemoved: chapterIds.length }
    }
    case 'sync': {
      let queued = 0
      for (const mangaId of mangaIds) {
        const sourceRow = await getPrimarySourceRow(db, mangaId)
        if (!sourceRow?.sourceMangaId) {
          continue
        }

        const jobId = crypto.randomUUID()
        const oldSyncStatus = sourceRow.syncStatus
        await markSourceSyncing(db, { sourceRowId: sourceRow.id })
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
          logger.error('Bulk sync dispatch failed', {
            mangaId,
            error: error instanceof Error ? error.message : String(error)
          })
          await restoreSourceSyncPhase(db, { sourceRowId: sourceRow.id }, oldSyncStatus)
          throw createError({ statusCode: 500, statusMessage: `Failed to queue sync for ${mangaId}` })
        }
        queued++
      }
      return { action, queued }
    }
    default: {
      const _exhaustive: never = action
      throw createError({ statusCode: 400, statusMessage: `Unsupported action: ${String(_exhaustive)}` })
    }
  }
})
