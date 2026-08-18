import { describe, expect, it } from 'vitest'

import { SyncStatus } from '@skald-scan/shared'

import { sourceSyncPhasePatch } from '../utils/source-sync-phase'

describe('sourceSyncPhasePatch', () => {
  it('marks Syncing and clears lastError when a Sync Job starts', () => {
    expect(sourceSyncPhasePatch({ phase: 'syncing' })).toEqual({
      syncStatus: SyncStatus.Syncing,
      lastError: null
    })
  })

  it('marks Idle and clears lastError when the Sync Job finishes', () => {
    const lastSyncedAt = new Date('2026-08-18T12:00:00.000Z')
    expect(sourceSyncPhasePatch({
      phase: 'idle',
      completion: { lastSyncedAt, remoteChapterCount: 12 }
    })).toEqual({
      syncStatus: SyncStatus.Idle,
      lastError: null,
      lastSyncedAt,
      remoteChapterCount: 12
    })
  })

  it('keeps a reclaim note on Idle after stuck Syncing', () => {
    expect(sourceSyncPhasePatch({
      phase: 'idle',
      lastError: 'Reset stuck Syncing status'
    })).toEqual({
      syncStatus: SyncStatus.Idle,
      lastError: 'Reset stuck Syncing status'
    })
  })

  it('marks Error with the Sync Job failure', () => {
    expect(sourceSyncPhasePatch({
      phase: 'error',
      lastError: 'Failed to dispatch 2/4 download jobs'
    })).toEqual({
      syncStatus: SyncStatus.Error,
      lastError: 'Failed to dispatch 2/4 download jobs'
    })
  })

  it('restores the previous phase without rewriting lastError', () => {
    expect(sourceSyncPhasePatch({
      phase: 'restore',
      previousStatus: SyncStatus.Error
    })).toEqual({
      syncStatus: SyncStatus.Error
    })
  })

  it('restores Idle when the previous phase is missing', () => {
    expect(sourceSyncPhasePatch({
      phase: 'restore',
      previousStatus: null
    })).toEqual({
      syncStatus: SyncStatus.Idle
    })
  })
})
