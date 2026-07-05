import { manga, mangaSources, SyncStatus } from '@skald-scan/shared'
import { eq, inArray } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getCloudflareStorageEnv,
  getDatabaseFromEvent,
  getPrimarySourceRow,
  getStorageFromEvent,
  getSyncQueueFromEvent,
  readEventBody,
  requireAdminRole,
  softDeleteMangaChapters,
  useDrizzle
} from '../../../utils/storage'
import { dispatchSyncQueueMessage } from '../../../utils/sync-queue'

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

    const env = getCloudflareStorageEnv(event)
    const { chapterIds } = await softDeleteMangaChapters(env, mangaIds)

    return { action, count: mangaIds.length, chaptersRemoved: chapterIds.length }
  }

  if (action === 'sync') {
    const records = await db.select({
      id: manga.id,
      mangaDexId: manga.mangaDexId
    })
      .from(manga)
      .where(inArray(manga.id, mangaIds))
      .all()

    let queued = 0
    for (const record of records) {
      if (!record.mangaDexId) continue

      const sourceRow = await getPrimarySourceRow(db, record.id)
      if (!sourceRow) continue

      const jobId = crypto.randomUUID()
      await db.update(mangaSources)
        .set({ syncStatus: SyncStatus.Syncing })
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
          mangaId: record.id,
          sourceId: 'mangadex',
          sourceMangaId: record.mangaDexId
        }
      )
      queued++
    }
    return { action, queued }
  }

  throw createError({ statusCode: 400, statusMessage: 'Unsupported action' })
})
