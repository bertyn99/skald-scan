import { manga, mangaSources, SyncStatus } from '@skald-scan/shared'
import { BUILTIN_SOURCES, createDefaultRegistry } from '@skald-scan/sources'
import { eq, isNull } from 'drizzle-orm'
import { defineEventHandler } from 'h3'
import { useDrizzle, requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const db = useDrizzle(event)

  // No pagination — we aggregate every row in JS below. Cap the scan to avoid
  // unbounded memory growth on libraries with thousands of manga × sources.
  // Soft-deleted manga keep manga_sources rows; exclude them from health counts.
  const SOURCES_HEALTH_LIMIT = 5_000

  const rows = await db.select({
    sourceId: mangaSources.sourceId,
    syncPriority: mangaSources.syncPriority,
    autoSyncEnabled: mangaSources.autoSyncEnabled,
    syncStatus: mangaSources.syncStatus,
    lastError: mangaSources.lastError,
    lastSyncedAt: mangaSources.lastSyncedAt
  })
    .from(mangaSources)
    .innerJoin(manga, eq(mangaSources.mangaId, manga.id))
    .where(isNull(manga.deletedAt))
    .limit(SOURCES_HEALTH_LIMIT)
    .all()

  const registry = createDefaultRegistry(BUILTIN_SOURCES)

  const bySource = new Map<string, {
    totalManga: number
    primaryCount: number
    autoSyncCount: number
    errorCount: number
    syncingCount: number
    lastError: string | null
    lastSyncedAt: number | null
  }>()

  for (const row of rows) {
    let agg = bySource.get(row.sourceId)
    if (!agg) {
      agg = {
        totalManga: 0,
        primaryCount: 0,
        autoSyncCount: 0,
        errorCount: 0,
        syncingCount: 0,
        lastError: null,
        lastSyncedAt: null
      }
      bySource.set(row.sourceId, agg)
    }
    agg.totalManga++
    if (row.syncPriority !== null) agg.primaryCount++
    if (row.autoSyncEnabled) agg.autoSyncCount++
    if (row.syncStatus === SyncStatus.Error) agg.errorCount++
    if (row.syncStatus === SyncStatus.Syncing) agg.syncingCount++

    const syncedMs = row.lastSyncedAt instanceof Date
      ? row.lastSyncedAt.getTime()
      : row.lastSyncedAt ? Number(row.lastSyncedAt) : 0
    if (syncedMs > (agg.lastSyncedAt ?? 0)) {
      agg.lastSyncedAt = syncedMs || null
    }
    if (row.lastError && !agg.lastError) {
      agg.lastError = row.lastError
    }
  }

  const health = BUILTIN_SOURCES.factories.map((factory) => {
    const agg = bySource.get(factory.id)
    return {
      sourceId: factory.id,
      sourceName: registry.get(factory.id)?.name ?? factory.id,
      totalManga: agg?.totalManga ?? 0,
      primaryCount: agg?.primaryCount ?? 0,
      autoSyncCount: agg?.autoSyncCount ?? 0,
      errorCount: agg?.errorCount ?? 0,
      syncingCount: agg?.syncingCount ?? 0,
      lastError: agg?.lastError ?? null,
      lastSyncedAt: agg?.lastSyncedAt ?? null
    }
  })

  health.sort((a, b) => {
    if (a.errorCount > 0 && b.errorCount === 0) return -1
    if (a.errorCount === 0 && b.errorCount > 0) return 1
    return b.totalManga - a.totalManga
  })

  return {
    sources: health,
    totalSources: health.length,
    totalErrors: health.reduce((sum, s) => sum + s.errorCount, 0)
  }
})
