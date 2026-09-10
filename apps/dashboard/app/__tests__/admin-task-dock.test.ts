import { describe, expect, it } from 'vitest'

import {
  RANGE_SYNC_STEPS,
  rangeSyncStepIndex,
  rangeSyncSummaryLine,
  rangeSyncTaskSummary,
  type RangeSyncTask
} from '../../app/utils/admin-task-dock'

function task(overrides: Partial<RangeSyncTask> = {}): RangeSyncTask {
  return {
    id: 't1',
    kind: 'range-sync',
    mangaId: 'm1',
    title: 'The Breaker',
    sourceId: 'weebcentral',
    fromChapter: 4,
    toChapter: 34,
    phase: 'submitting',
    step: 0,
    queued: 0,
    admitted: 0,
    skipped: [],
    chapters: [],
    settled: false,
    ...overrides
  }
}

describe('rangeSyncTaskSummary', () => {
  it('advances the bar through queueing steps until every chapter is pending', () => {
    expect(rangeSyncStepIndex(task({ step: 0 }))).toBe(1)
    expect(rangeSyncTaskSummary(task({ step: 0 })).percent).toBe(25)
    expect(rangeSyncSummaryLine(task({ step: 0 }))).toBe('Submitting · chapters 4–34')
    expect(rangeSyncSummaryLine(task({ step: 2 }))).toBe('Resetting to pending · chapters 4–34')

    const complete = task({
      phase: 'complete',
      step: RANGE_SYNC_STEPS.length - 1,
      queued: 10,
      admitted: 6,
      skipped: [{ chapterNumber: 13, reason: 'No matching chapter on selected source' }],
      chapters: [
        { id: 'a', chapterNumber: 4 },
        { id: 'b', chapterNumber: 5 }
      ],
      settled: true
    })

    expect(rangeSyncStepIndex(complete)).toBe(RANGE_SYNC_STEPS.length)
    expect(rangeSyncTaskSummary(complete)).toMatchObject({
      queued: 10,
      skipped: 1,
      failed: 0,
      percent: 100
    })
    expect(rangeSyncSummaryLine(complete)).toBe('10 queued for re-download · 1 skipped')
  })
})
