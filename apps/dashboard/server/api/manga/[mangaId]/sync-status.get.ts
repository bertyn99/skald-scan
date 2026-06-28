import { mangaDexSync } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { useDrizzle, readEventParam, requireAuthenticatedSession } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const sync = await db.select({
    id: mangaDexSync.id,
    mangaId: mangaDexSync.mangaId,
    syncStatus: mangaDexSync.syncStatus,
    lastSyncedAt: mangaDexSync.lastSyncedAt,
    lastError: mangaDexSync.lastError,
    remoteChapterCount: mangaDexSync.remoteChapterCount,
    autoSyncEnabled: mangaDexSync.autoSyncEnabled,
    languages: mangaDexSync.languages,
    lastMetadataRefreshAt: mangaDexSync.lastMetadataRefreshAt,
  })
    .from(mangaDexSync)
    .where(eq(mangaDexSync.mangaId, mangaId))
    .get()

  if (!sync) {
    throw createError({ statusCode: 404, statusMessage: 'Sync status not found for this manga' })
  }

  return sync
})
