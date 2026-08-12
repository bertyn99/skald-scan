import { describe, expect, it, vi } from 'vitest'

import { pruneProcessedJobs } from '../services/prune-processed-jobs'

import { createMockD1 } from './fixtures'

describe('pruneProcessedJobs', () => {
  it('deletes completed, failed, and cancelled rows older than retention cutoffs', async () => {
    const now = Date.UTC(2026, 5, 1)
    const binds: unknown[][] = []

    const db = createMockD1([
      {
        onBind: (args) => { binds.push(args) },
        runResult: { success: true, meta: { changes: 4 } }
      },
      {
        onBind: (args) => { binds.push(args) },
        runResult: { success: true, meta: { changes: 2 } }
      },
      {
        onBind: (args) => { binds.push(args) },
        runResult: { success: true, meta: { changes: 1 } }
      }
    ])

    const result = await pruneProcessedJobs(db, {
      now,
      completedRetentionDays: 30,
      failedRetentionDays: 90,
      batchSize: 5000
    })

    expect(result).toEqual({ deletedCompleted: 4, deletedFailed: 2, deletedCancelled: 1 })
    expect(binds).toHaveLength(3)
    expect(binds[0]?.[0]).toBe('completed')
    expect(binds[1]?.[0]).toBe('failed')
    expect(binds[2]?.[0]).toBe('cancelled')
  })

  it('loops until a batch returns fewer rows than batchSize', async () => {
    const db = createMockD1([
      { runResult: { success: true, meta: { changes: 2 } } },
      { runResult: { success: true, meta: { changes: 2 } } },
      { runResult: { success: true, meta: { changes: 1 } } },
      { runResult: { success: true, meta: { changes: 0 } } },
      { runResult: { success: true, meta: { changes: 0 } } }
    ])

    const result = await pruneProcessedJobs(db, {
      now: Date.UTC(2026, 5, 1),
      batchSize: 2
    })

    expect(result.deletedCompleted).toBe(5)
    expect(result.deletedFailed).toBe(0)
    expect(result.deletedCancelled).toBe(0)
    expect(db.prepare).toHaveBeenCalledTimes(5)
  })
})
