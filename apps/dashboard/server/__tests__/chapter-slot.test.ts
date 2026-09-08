import { describe, expect, it } from 'vitest'

import { ChapterStatus } from '@skald-scan/shared'

import { chapterSlotKey, decideChapterSlot, isStaleDownloadSource } from '../utils/chapter-slot'

const STALE_MS = 16 * 60 * 1000

function occupant(
  id: string,
  status: typeof ChapterStatus[keyof typeof ChapterStatus],
  extras?: { sourceId?: string | null, pagesCount?: number | null, pageRowCount?: number }
) {
  return {
    id,
    status,
    sourceId: extras?.sourceId ?? 'mangadex',
    pagesCount: extras?.pagesCount ?? 0,
    pageRowCount: extras?.pageRowCount
  }
}

describe('chapterSlotKey', () => {
  it('identifies a Chapter slot by number and language', () => {
    expect(chapterSlotKey(12, 'EN')).toBe('12:en')
    expect(chapterSlotKey(1, null)).toBe('1:en')
  })
})

describe('decideChapterSlot fill', () => {
  it('supersedes when another Chapter in the slot is already Available', () => {
    expect(decideChapterSlot({
      intent: 'fill',
      actingChapterId: 'clone',
      actingJobId: 'job-1',
      occupants: [occupant('kept', ChapterStatus.Available, { pagesCount: 24 })],
      jobs: []
    })).toEqual({
      action: 'supersedeSibling',
      availableChapterId: 'kept'
    })
  })

  it('skips when another fresh Job already owns this Chapter', () => {
    expect(decideChapterSlot({
      intent: 'fill',
      actingChapterId: 'c-1',
      actingJobId: 'job-self',
      occupants: [],
      jobs: [
        { jobId: 'job-self', claimedAt: Date.now() },
        { jobId: 'job-other', claimedAt: Date.now() }
      ]
    })).toEqual({ action: 'skipConcurrent' })
  })

  it('proceeds when the only Available sibling has no pages', () => {
    expect(decideChapterSlot({
      intent: 'fill',
      actingChapterId: 'clone',
      actingJobId: 'job-1',
      occupants: [occupant('ghost', ChapterStatus.Available, { pagesCount: 0 })],
      jobs: []
    })).toEqual({ action: 'proceed' })
  })

  it('proceeds when the slot is empty and this Job is the only fresh claim', () => {
    expect(decideChapterSlot({
      intent: 'fill',
      actingChapterId: 'c-1',
      actingJobId: 'job-1',
      occupants: [],
      jobs: [{ jobId: 'job-1', claimedAt: Date.now() }]
    })).toEqual({ action: 'proceed' })
  })

  it('ignores stale concurrent Jobs', () => {
    expect(decideChapterSlot({
      intent: 'fill',
      actingChapterId: 'c-1',
      actingJobId: 'job-1',
      occupants: [],
      jobs: [
        { jobId: 'job-1', claimedAt: Date.now() },
        { jobId: 'job-old', claimedAt: Date.now() - STALE_MS }
      ]
    })).toEqual({ action: 'proceed' })
  })
})

describe('decideChapterSlot cover', () => {
  it('does not insert when the slot already has an Available Chapter', () => {
    expect(decideChapterSlot({
      intent: 'cover',
      occupants: [occupant('kept', ChapterStatus.Available, { pagesCount: 24 })],
      jobs: []
    })).toEqual({
      action: 'supersedeSibling',
      availableChapterId: 'kept'
    })
  })

  it('defers when the slot is already Pending', () => {
    expect(decideChapterSlot({
      intent: 'cover',
      occupants: [occupant('waiting', ChapterStatus.Pending)],
      jobs: []
    })).toEqual({ action: 'defer' })
  })

  it('proceeds when Available occupants have no pages', () => {
    expect(decideChapterSlot({
      intent: 'cover',
      occupants: [occupant('ghost', ChapterStatus.Available, { pagesCount: 0 })],
      jobs: []
    })).toEqual({ action: 'proceed' })
  })

  it('proceeds when the slot has only Unavailable Chapters', () => {
    expect(decideChapterSlot({
      intent: 'cover',
      occupants: [occupant('gone', ChapterStatus.Unavailable)],
      jobs: []
    })).toEqual({ action: 'proceed' })
  })
})

describe('decideChapterSlot replace', () => {
  it('proceeds when the existing Chapter is already Available', () => {
    expect(decideChapterSlot({
      intent: 'replace',
      actingChapterId: 'c-1',
      targetSourceId: 'comick',
      occupants: [occupant('c-1', ChapterStatus.Available, { sourceId: 'mangadex', pagesCount: 10, pageRowCount: 10 })],
      jobs: []
    })).toEqual({ action: 'proceed' })
  })

  it('proceeds when Processing is from the same Content Source', () => {
    expect(decideChapterSlot({
      intent: 'replace',
      actingChapterId: 'c-1',
      targetSourceId: 'comick',
      occupants: [occupant('c-1', ChapterStatus.Processing, { sourceId: 'comick', pagesCount: 0, pageRowCount: 0 })],
      jobs: [{ jobId: 'job-dl', claimedAt: Date.now() }]
    })).toEqual({ action: 'proceed' })
  })

  it('defers when another Source is still downloading with pages in progress', () => {
    expect(decideChapterSlot({
      intent: 'replace',
      actingChapterId: 'c-1',
      targetSourceId: 'comick',
      occupants: [occupant('c-1', ChapterStatus.Processing, {
        sourceId: 'mangadex',
        pagesCount: 12,
        pageRowCount: 4
      })],
      jobs: [{ jobId: 'job-dl', claimedAt: Date.now() }]
    })).toEqual({ action: 'defer' })
  })

  it('proceeds when the other-Source Processing download is stale or empty', () => {
    expect(decideChapterSlot({
      intent: 'replace',
      actingChapterId: 'c-1',
      targetSourceId: 'comick',
      occupants: [occupant('c-1', ChapterStatus.Processing, {
        sourceId: 'mangadex',
        pagesCount: 0,
        pageRowCount: 0
      })],
      jobs: [{ jobId: 'job-dl', claimedAt: Date.now() - STALE_MS }]
    })).toEqual({ action: 'proceed' })
  })
})

describe('isStaleDownloadSource', () => {
  it('is stale when the Chapter has moved to another Source', () => {
    expect(isStaleDownloadSource(
      { sourceId: 'mangapill', sourceChapterId: 'pill-4' },
      { sourceId: 'mangadex', sourceChapterId: 'md-4' }
    )).toBe(true)
  })

  it('is stale when the same Source rewrote the remote chapter id', () => {
    expect(isStaleDownloadSource(
      { sourceId: 'mangadex', sourceChapterId: 'md-new' },
      { sourceId: 'mangadex', sourceChapterId: 'md-old' }
    )).toBe(true)
  })

  it('is current when provenance matches the queue message', () => {
    expect(isStaleDownloadSource(
      { sourceId: 'mangapill', sourceChapterId: 'pill-4' },
      { sourceId: 'mangapill', sourceChapterId: 'pill-4' }
    )).toBe(false)
  })
})
