import { describe, expect, it } from 'vitest'
import { ChapterStatus } from '@skald-scan/shared'

import { rangeSyncSummaryLine, rangeSyncTaskSummary, type RangeSyncTask } from '../../app/utils/admin-task-dock'

function task(chapters: RangeSyncTask['chapters']): RangeSyncTask {
  return {
    id: 't1',
    kind: 'range-sync',
    mangaId: 'm1',
    title: 'The Breaker',
    sourceId: 'weebcentral',
    fromChapter: 4,
    toChapter: 34,
    queued: chapters.length,
    admitted: 6,
    skipped: [{ chapterNumber: 13, reason: 'No matching chapter on selected source' }],
    chapters,
    settled: false
  }
}

describe('rangeSyncTaskSummary', () => {
  it('counts available vs in-flight chapters for the collapsed dock', () => {
    const summary = rangeSyncTaskSummary(task([
      { id: 'a', chapterNumber: 4, status: ChapterStatus.Available, pagesCount: 22 },
      { id: 'b', chapterNumber: 5, status: ChapterStatus.Processing, pagesCount: 0 },
      { id: 'c', chapterNumber: 6, status: ChapterStatus.Pending, pagesCount: 0 }
    ]))

    expect(summary).toMatchObject({
      available: 1,
      processing: 1,
      pending: 1,
      total: 3,
      skipped: 1,
      percent: 33
    })
    expect(rangeSyncSummaryLine(task([
      { id: 'a', chapterNumber: 4, status: ChapterStatus.Available, pagesCount: 22 },
      { id: 'b', chapterNumber: 5, status: ChapterStatus.Processing, pagesCount: 0 },
      { id: 'c', chapterNumber: 6, status: ChapterStatus.Pending, pagesCount: 0 }
    ]))).toBe('1/3 available · 1 downloading · 1 waiting')
  })
})
