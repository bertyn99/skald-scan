import { SyncStatus } from '@skald-scan/shared'

import {
  applyMangaSourcePatch,
  type MangaSourceFieldPatch,
  type MangaSourceRef
} from '../queries/sources.ts'
import type { DrizzleD1Database } from './drizzle.ts'

export type SourceSyncRef = MangaSourceRef

export type SourceSyncCompletion = {
  lastSyncedAt?: Date
  remoteChapterCount?: number
}

export type SourceSyncPhaseInput =
  | { phase: 'syncing' }
  | { phase: 'idle', lastError?: string | null, completion?: SourceSyncCompletion }
  | { phase: 'error', lastError: string, completion?: SourceSyncCompletion }
  | { phase: 'restore', previousStatus: string | null }

export function sourceSyncPhasePatch(input: SourceSyncPhaseInput): MangaSourceFieldPatch {
  switch (input.phase) {
    case 'syncing':
      return {
        syncStatus: SyncStatus.Syncing,
        lastError: null
      }
    case 'idle':
      return {
        syncStatus: SyncStatus.Idle,
        lastError: input.lastError !== undefined ? input.lastError : null,
        ...input.completion
      }
    case 'error':
      return {
        syncStatus: SyncStatus.Error,
        lastError: input.lastError,
        ...input.completion
      }
    case 'restore':
      return {
        syncStatus: input.previousStatus ?? SyncStatus.Idle
      }
    default: {
      const _exhaustive: never = input
      throw new Error(`Unhandled source sync phase: ${String((_exhaustive as SourceSyncPhaseInput).phase)}`)
    }
  }
}

export async function markSourceSyncing(
  db: DrizzleD1Database,
  ref: SourceSyncRef
): Promise<void> {
  await applyMangaSourcePatch(db, ref, sourceSyncPhasePatch({ phase: 'syncing' }))
}

export async function markSourceIdle(
  db: DrizzleD1Database,
  ref: SourceSyncRef,
  options?: { lastError?: string | null, completion?: SourceSyncCompletion }
): Promise<void> {
  await applyMangaSourcePatch(db, ref, sourceSyncPhasePatch({
    phase: 'idle',
    lastError: options?.lastError,
    completion: options?.completion
  }))
}

export async function markSourceError(
  db: DrizzleD1Database,
  ref: SourceSyncRef,
  lastError: string,
  completion?: SourceSyncCompletion
): Promise<void> {
  await applyMangaSourcePatch(db, ref, sourceSyncPhasePatch({
    phase: 'error',
    lastError,
    completion
  }))
}

export async function restoreSourceSyncPhase(
  db: DrizzleD1Database,
  ref: SourceSyncRef,
  previousStatus: string | null
): Promise<void> {
  await applyMangaSourcePatch(db, ref, sourceSyncPhasePatch({
    phase: 'restore',
    previousStatus
  }))
}

export function isSourceSyncing(status: string | null | undefined): boolean {
  return status === SyncStatus.Syncing
}
