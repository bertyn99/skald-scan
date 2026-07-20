import { manga, mangaSources, SyncStatus } from '@skald-scan/shared'
import { eq, inArray } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getDatabaseFromEvent,
  getPrimarySourceRow,
  getStorageFromEvent,
  readEventBody,
  requireAdminRole,
  softDeleteMangaChapters,
  useDrizzle
} from '../../../utils/storage'
import { logger } from '../../../utils/logger'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

type BulkBody = {
  action?: 'delete' | 'sync'
  mangaIds?: string[]
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const body = await readEventBody<BulkBody>(event)
  const action = body.action
  const mangaIds = body.mangaIds?.filter(Boolean) ?? []

  if (!action || mangaIds.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'action and mangaIds are required' })
  }

  const db = useDrizzle(event)

  if (action === 'delete') {
    for (let i = 0; i < mangaIds.length; i += 50) {
      const chunk = mangaIds.slice(i, i + 50)
      await db.update(manga)
        .set({ deletedAt: new Date() })
        .where(inArray(manga.id, chunk))
    }

    const storage = getStorageFromEvent(event)
    const dbBinding = getDatabaseFromEvent(event)
    const { chapterIds } = await softDeleteMangaChapters({ STORAGE: storage, DB: dbBinding }, mangaIds)

    return { action, count: mangaIds.length, chaptersRemoved: chapterIds.length }
  }

  if (action === 'sync') {
    let queued = 0
    for (const mangaId of mangaIds) {
      const sourceRow = await getPrimarySourceRow(db, mangaId)
      if (!sourceRow?.sourceMangaId) {
        continue
      }

      const jobId = crypto.randomUUID()
      const oldSyncStatus = sourceRow.syncStatus
      await db.update(mangaSources)
        .set({ syncStatus: SyncStatus.Syncing })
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
        logger.error('Bulk sync dispatch failed', {
          mangaId,
          error: error instanceof Error ? error.message : String(error)
        })
        await db.update(mangaSources)
          .set({ syncStatus: oldSyncStatus })
          .where(eq(mangaSources.id, sourceRow.id))
        throw createError({ statusCode: 500, statusMessage: `Failed to queue sync for ${mangaId}` })
      }
      queued++
    }
    return { action, queued }
  }

  throw createError({ statusCode: 400, statusMessage: 'Unsupported action' })
})
