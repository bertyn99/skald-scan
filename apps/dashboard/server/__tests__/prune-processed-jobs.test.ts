import { describe, expect, it, vi } from 'vitest'

import { pruneProcessedJobs } from '../services/prune-processed-jobs'

import { createMockD1 } from './fixtures'

describe('pruneProcessedJobs', () => {
  it('deletes completed and failed rows older than retention cutoffs', async () => {
    const now = Date.UTC(2026, 5, 1)
    const binds: unknown[][] = []

    const db = createMockD1([
      {
        onBind: (args) => { binds.push(args) },
        runResult: { success: true, meta: { changes: 4 } },
      },
      {
        onBind: (args) => { binds.push(args) },
        runResult: { success: true, meta: { changes: 2 } },
      },
    ])

    const result = await pruneProcessedJobs(db, {
      now,
      completedRetentionDays: 30,
      failedRetentionDays: 90,
      batchSize: 5000,
    })

    expect(result).toEqual({ deletedCompleted: 4, deletedFailed: 2 })
    expect(binds).toHaveLength(2)
    expect(binds[0]?.[0]).toBe('completed')
    expect(binds[1]?.[0]).toBe('failed')
  })

  it('loops until a batch returns fewer rows than batchSize', async () => {
    const db = createMockD1([
      { runResult: { success: true, meta: { changes: 2 } } },
      { runResult: { success: true, meta: { changes: 2 } } },
      { runResult: { success: true, meta: { changes: 1 } } },
      { runResult: { success: true, meta: { changes: 0 } } },
    ])

    const result = await pruneProcessedJobs(db, {
      now: Date.UTC(2026, 5, 1),
      batchSize: 2,
    })

    expect(result.deletedCompleted).toBe(5)
    expect(db.prepare).toHaveBeenCalledTimes(4)
  })
})
