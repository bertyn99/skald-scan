import { mangaSources, SyncStatus } from '@skald-scan/shared'
import { and, asc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'

import { logger } from '../utils/logger'
import type { SyncQueueMessage } from '../utils/storage'
import { type D1Binding, useDrizzle } from '../utils/drizzle'

interface QueueBinding {
  send: (message: SyncQueueMessage) => Promise<void>
}

const MAX_MANGA_PER_RUN = 5
const SYNC_INTERVAL_MS = 30 * 60 * 1000 // 30 minutes

export async function handleScheduledSync(
  env: { DB: D1Binding, SYNC_QUEUE: QueueBinding }
): Promise<{ synced: number, queued: number }> {
  const db = useDrizzle(env.DB)

  const cutoff = new Date(Date.now() - SYNC_INTERVAL_MS)

  const due = await db.select({
    id: mangaSources.id,
    mangaId: mangaSources.mangaId,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(mangaSources)
    .where(and(
      eq(mangaSources.autoSyncEnabled, true),
      isNotNull(mangaSources.syncPriority),
      eq(mangaSources.syncStatus, SyncStatus.Idle),
      or(isNull(mangaSources.lastSyncedAt), lt(mangaSources.lastSyncedAt, cutoff))
    ))
    .orderBy(asc(mangaSources.syncPriority), asc(mangaSources.lastSyncedAt))
    .limit(MAX_MANGA_PER_RUN)
    .all()

  if (due.length === 0) {
    return { synced: 0, queued: 0 }
  }

  for (const record of due) {
    await db.update(mangaSources)
      .set({ syncStatus: SyncStatus.Syncing })
      .where(eq(mangaSources.id, record.id))

    try {
      await env.SYNC_QUEUE.send({
        jobId: crypto.randomUUID(),
        mangaId: record.mangaId,
        type: 'sync-chapters',
        sourceId: record.sourceId,
        sourceMangaId: record.sourceMangaId
      })
    } catch (error) {
      logger.error('Scheduled sync dispatch failed', {
        mangaId: record.mangaId,
        sourceId: record.sourceId,
        error: error instanceof Error ? error.message : String(error)
      })
      await db.update(mangaSources)
        .set({ syncStatus: SyncStatus.Idle })
        .where(eq(mangaSources.id, record.id))
      throw error
    }
  }

  return { synced: due.length, queued: due.length }
}
