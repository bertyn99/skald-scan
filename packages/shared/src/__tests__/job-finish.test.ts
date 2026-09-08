import { describe, expect, it } from 'vitest'

import {
  encodeJobFinish,
  jobFinishLogFields,
  readJobFinish
} from '../job-finish'

describe('encodeJobFinish', () => {
  it('records listed vs stored page counts for a full download', () => {
    expect(encodeJobFinish({
      type: 'pages',
      outcome: 'stored',
      listed: 18,
      stored: 18
    })).toEqual({
      finish: { v: 1, type: 'pages', outcome: 'stored', listed: 18, stored: 18 },
      pagesCount: 18,
      pagesListed: 18
    })
  })

  it('dual-writes skip flags so legacy Jobs rows still parse', () => {
    expect(encodeJobFinish({
      type: 'pages',
      outcome: 'skipped',
      reason: 'duplicate',
      availableChapterId: 'ch-available'
    })).toMatchObject({
      skippedDuplicate: true,
      availableChapterId: 'ch-available'
    })
  })

  it('rejects stored counts that exceed listed', () => {
    expect(() => encodeJobFinish({
      type: 'pages',
      outcome: 'stored',
      listed: 2,
      stored: 3
    })).toThrow('stored cannot exceed listed')
  })
})

describe('readJobFinish', () => {
  it('summarizes a complete page download as listed/stored', () => {
    const encoded = encodeJobFinish({
      type: 'pages',
      outcome: 'stored',
      listed: 18,
      stored: 18
    })

    expect(readJobFinish(encoded, 'completed')).toEqual({
      summary: '18/18 pages stored',
      tone: 'stored',
      pagesListed: 18,
      pagesStored: 18
    })
  })

  it('flags an empty listing on failed Jobs', () => {
    const encoded = encodeJobFinish({
      type: 'pages',
      outcome: 'stored',
      listed: 0,
      stored: 0
    })

    expect(readJobFinish(encoded, 'failed')).toEqual({
      summary: '0/0 pages listed',
      tone: 'empty',
      pagesListed: 0,
      pagesStored: 0
    })
  })

  it('flags a partial store when stored is below listed', () => {
    expect(readJobFinish({
      pagesListed: 20,
      pagesCount: 7
    }, 'failed')).toEqual({
      summary: '7/20 pages stored',
      tone: 'partial',
      pagesListed: 20,
      pagesStored: 7
    })
  })

  it('explains skip-as-success instead of implying a download', () => {
    expect(readJobFinish({
      type: 'download-pages',
      skippedDuplicate: true,
      availableChapterId: 'ch-available'
    }, 'completed')).toEqual({
      summary: 'Skipped — slot already has readable pages',
      tone: 'skipped'
    })
  })

  it('lifts a legacy pagesCount-only blob as listed=stored', () => {
    expect(readJobFinish({ pagesCount: 5 }, 'completed')).toEqual({
      summary: '5/5 pages stored',
      tone: 'stored',
      pagesListed: 5,
      pagesStored: 5
    })
  })

  it('includes Download wave admits on a Sync Job', () => {
    const encoded = encodeJobFinish({
      type: 'sync-chapters',
      newChapters: 12,
      skippedDuplicates: 3,
      prunedDuplicates: 1,
      downloadWaveDispatched: 3,
      downloadWaveFailures: 0
    })

    expect(readJobFinish(encoded, 'completed').summary)
      .toBe('12 new chapters · 3 downloads admitted · 3 slots already filled')
  })

  it('marks a completed page Job with no result payload as unrecorded', () => {
    expect(readJobFinish({
      type: 'download-pages',
      mangaId: 'm-1',
      chapterId: 'c-1'
    }, 'completed')).toEqual({
      summary: 'Completed with no recorded result',
      tone: 'unrecorded'
    })
  })

  it('does not invent a result for Import or in-flight Jobs', () => {
    expect(readJobFinish({ type: 'import-manga', mangaId: 'm-1' }, 'completed')).toEqual({
      summary: undefined,
      tone: 'none'
    })
    expect(readJobFinish({ type: 'download-pages' }, 'processing')).toEqual({
      summary: undefined,
      tone: 'none'
    })
  })

  it('does not throw on malformed metadata', () => {
    expect(readJobFinish({ finish: 'nope' }, 'completed').tone).toBe('none')
  })
})

describe('jobFinishLogFields', () => {
  it('emits listed/stored for Coolify ingest logs', () => {
    expect(jobFinishLogFields({
      type: 'pages',
      outcome: 'stored',
      listed: 18,
      stored: 18
    })).toEqual({ pages: { listed: 18, stored: 18 } })
  })

  it('emits skip reason for no-op completes', () => {
    expect(jobFinishLogFields({
      type: 'pages',
      outcome: 'skipped',
      reason: 'stale-source',
      messageSourceId: 'mangahere',
      chapterSourceId: 'mangadex'
    })).toEqual({
      skip: {
        reason: 'stale-source',
        messageSourceId: 'mangahere',
        chapterSourceId: 'mangadex'
      }
    })
  })
})
