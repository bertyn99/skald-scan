import { describe, expect, it } from 'vitest'

import {
  buildJobClaimMetadata,
  jobTypeLabel,
  parseJobMetadata,
  summarizeJobs
} from '../utils/parse-job-metadata'

describe('parseJobMetadata', () => {
  it('reads explicit type and queue from claim metadata', () => {
    const metadata = buildJobClaimMetadata({
      type: 'download-pages',
      mangaId: 'manga-1',
      chapterId: 'chapter-1'
    })

    expect(parseJobMetadata(metadata, 'processing')).toEqual({
      type: 'download-pages',
      queue: 'download',
      mangaId: 'manga-1',
      chapterId: 'chapter-1'
    })
  })

  it('infers sync-chapters from legacy metadata', () => {
    expect(parseJobMetadata(JSON.stringify({ newChapters: 2 }), 'completed')).toEqual({
      type: 'sync-chapters',
      queue: 'control',
      detail: '2 new chapters'
    })
  })

  it('uses DLQ sourceQueue metadata for failed jobs', () => {
    expect(parseJobMetadata(JSON.stringify({
      type: 'download-pages',
      sourceQueue: 'download',
      error: 'Message moved to dead-letter queue'
    }), 'failed')).toEqual({
      type: 'download-pages',
      queue: 'download',
      error: 'Message moved to dead-letter queue'
    })
  })
})

describe('summarizeJobs', () => {
  it('groups counts by queue and status', () => {
    const summary = summarizeJobs([
      {
        status: 'processing',
        metadata: buildJobClaimMetadata({ type: 'sync-chapters', mangaId: 'm-1' })
      },
      {
        status: 'failed',
        metadata: buildJobClaimMetadata({ type: 'download-pages', mangaId: 'm-1', chapterId: 'c-1' })
      },
      {
        status: 'completed',
        metadata: buildJobClaimMetadata({ type: 'import-manga' })
      }
    ])

    expect(summary.control.processing).toBe(1)
    expect(summary.control.completed).toBe(1)
    expect(summary.download.failed).toBe(1)
    expect(summary.download.cancelled).toBe(0)
  })

  it('counts cancelled separately from failed', () => {
    const summary = summarizeJobs([
      {
        status: 'cancelled',
        metadata: JSON.stringify({
          type: 'download-pages',
          chapterId: 'c-1',
          error: 'Superseded'
        })
      }
    ])

    expect(summary.download.cancelled).toBe(1)
    expect(summary.download.failed).toBe(0)
  })
})

describe('jobTypeLabel', () => {
  it('returns readable labels', () => {
    expect(jobTypeLabel('extract-zip')).toBe('Extract ZIP')
    expect(jobTypeLabel('unknown')).toBe('Unknown')
  })
})
