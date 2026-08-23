import { manga, mangaSources, SyncStatus } from '@skald-scan/shared'
import { and, asc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'

import {
  reclaimStuckProcessingChapters,
  reclaimStuckSyncingSources
} from './reclaim-stuck-chapters'
import { admitDownloadWave } from '../utils/download-wave'
import { logger } from '../utils/logger'
import { markSourceIdle, markSourceSyncing } from '../utils/source-sync-phase'
import {
  dispatchSyncQueueMessage,
  type SyncQueueRuntimeEnv
} from '../utils/sync-queue'
import { useDrizzle } from '../utils/drizzle'

const MAX_MANGA_PER_RUN = 5
const SYNC_INTERVAL_MS = 30 * 60 * 1000 // 30 minutes

export async function handleScheduledSync(
  env: SyncQueueRuntimeEnv
): Promise<{
  synced: number
  queued: number
  reclaimed: number
  syncingReset: number
  admitted: number
}> {
  const reclaim = await reclaimStuckProcessingChapters(env)
  const syncingReclaim = await reclaimStuckSyncingSources(env)
  const wave = await admitDownloadWave(env)

  const db = useDrizzle(env.DB)
  const cutoff = new Date(Date.now() - SYNC_INTERVAL_MS)

  // Soft-delete leaves manga_sources intact — never schedule sync for deleted manga.
  const due = await db.select({
    id: mangaSources.id,
    mangaId: mangaSources.mangaId,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId
  })
    .from(mangaSources)
    .innerJoin(manga, eq(mangaSources.mangaId, manga.id))
    .where(and(
      isNull(manga.deletedAt),
      eq(mangaSources.autoSyncEnabled, true),
      isNotNull(mangaSources.syncPriority),
      eq(mangaSources.syncStatus, SyncStatus.Idle),
      or(isNull(mangaSources.lastSyncedAt), lt(mangaSources.lastSyncedAt, cutoff))
    ))
    .orderBy(asc(mangaSources.syncPriority), asc(mangaSources.lastSyncedAt))
    .limit(MAX_MANGA_PER_RUN)
    .all()

  if (due.length === 0) {
    return {
      synced: 0,
      queued: 0,
      reclaimed: reclaim.reclaimed,
      syncingReset: syncingReclaim.reset,
      admitted: wave.dispatched
    }
  }

  for (const record of due) {
    await markSourceSyncing(db, { sourceRowId: record.id })

    try {
      await dispatchSyncQueueMessage(env, {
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
      await markSourceIdle(db, { sourceRowId: record.id })
      throw error
    }
  }

  return {
    synced: due.length,
    queued: due.length,
    reclaimed: reclaim.reclaimed,
    syncingReset: syncingReclaim.reset,
    admitted: wave.dispatched
  }
}
