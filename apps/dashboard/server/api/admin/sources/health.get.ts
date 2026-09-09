import { SyncStatus } from '@skald-scan/shared'
import type { SourceKind } from '@skald-scan/sources'
import { defineEventHandler } from 'h3'

import { listHealthSourceRows } from '../../../queries/sources'
import { getSources, isIdentityTrustedSource } from '../../../utils/sources'
import { useDrizzle, requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const db = useDrizzle(event)

  const SOURCES_HEALTH_LIMIT = 5_000
  const rows = await listHealthSourceRows(db, SOURCES_HEALTH_LIMIT)

  const sources = getSources()
  const directory = sources.directory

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

  const health = directory.map((entry) => {
    const agg = bySource.get(entry.id)
    const circuit = sources.circuitStatus(entry.id)
    return {
      sourceId: entry.id,
      sourceName: entry.name,
      kind: entry.kind,
      defaultLanguages: [...entry.defaultLanguages],
      identityTrusted: isIdentityTrustedSource(entry.id),
      circuit: {
        failureCount: circuit.failureCount,
        threshold: circuit.threshold,
        cooldownMs: circuit.cooldownMs,
        isOpen: circuit.isOpen,
        blockedUntil: circuit.blockedUntil,
        retryAfterMs: circuit.retryAfterMs
      },
      totalManga: agg?.totalManga ?? 0,
      primaryCount: agg?.primaryCount ?? 0,
      autoSyncCount: agg?.autoSyncCount ?? 0,
      errorCount: agg?.errorCount ?? 0,
      syncingCount: agg?.syncingCount ?? 0,
      lastError: agg?.lastError ?? null,
      lastSyncedAt: agg?.lastSyncedAt ?? null
    }
  })

  const kindOrder = (kind: SourceKind) => (kind === 'content' ? 0 : 1)

  health.sort((a, b) => {
    const kindDiff = kindOrder(a.kind) - kindOrder(b.kind)
    if (kindDiff !== 0) return kindDiff
    if (a.errorCount > 0 && b.errorCount === 0) return -1
    if (a.errorCount === 0 && b.errorCount > 0) return 1
    return b.totalManga - a.totalManga
  })

  return {
    sources: health,
    totalSources: health.length,
    contentSourceCount: health.filter(s => s.kind === 'content').length,
    metadataSourceCount: health.filter(s => s.kind === 'metadata').length,
    totalErrors: health.reduce((sum, s) => sum + s.errorCount, 0)
  }
})
