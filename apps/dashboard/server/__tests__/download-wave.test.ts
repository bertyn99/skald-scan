import { describe, expect, it } from 'vitest'

import {
  DOWNLOAD_WAVE_SIZE,
  MAX_DOWNLOAD_SEND_DELAY_SECONDS,
  SOURCE_DOWNLOAD_IN_FLIGHT,
  pickDownloadWave,
  sourceAdmitDelaySeconds,
  sourceDownloadSendDelaySeconds
} from '../utils/download-wave'

function chapter(
  chapterNumber: number,
  extras?: {
    id?: string
    language?: string
    sourceId?: string | null
    mangaId?: string
    syncPriority?: number | null
  }
) {
  const language = extras?.language ?? 'en'
  const mangaId = extras?.mangaId ?? 'manga-a'
  return {
    id: extras?.id ?? `ch-${mangaId}-${chapterNumber}-${language}`,
    mangaId,
    chapterNumber,
    language,
    sourceId: extras?.sourceId === undefined ? 'flamecomics' : extras.sourceId,
    sourceChapterId: `src-${chapterNumber}-${language}`,
    ...(extras && 'syncPriority' in extras ? { syncPriority: extras.syncPriority } : {})
  }
}

describe('pickDownloadWave', () => {
  it('fills the first Chapters by number when a Source lists newest-first', () => {
    const pending = Array.from({ length: 134 }, (_, i) => chapter(134 - i))

    const picked = pickDownloadWave({ pending })

    expect(picked.map(ch => ch.chapterNumber)).toEqual(
      Array.from({ length: SOURCE_DOWNLOAD_IN_FLIGHT }, (_, i) => i + 1)
    )
    expect(picked).toHaveLength(SOURCE_DOWNLOAD_IN_FLIGHT)
  })

  it('admits Pending when stale Processing is not counted as a live wave', () => {
    const pending = Array.from({ length: 10 }, (_, i) => chapter(i + 1))

    const picked = pickDownloadWave({
      pending,
      inFlightByManga: new Map([['manga-a', 0]])
    })

    expect(picked.map(ch => ch.chapterNumber)).toEqual(
      Array.from({ length: SOURCE_DOWNLOAD_IN_FLIGHT }, (_, i) => i + 1)
    )
  })

  it('does not admit more Chapters while a Manga already holds a full wave', () => {
    expect(pickDownloadWave({
      pending: [chapter(11), chapter(12)],
      inFlightByManga: new Map([['manga-a', DOWNLOAD_WAVE_SIZE]])
    })).toEqual([])
  })

  it('admits the next unfinished Chapters after some of the wave complete', () => {
    const picked = pickDownloadWave({
      pending: [chapter(20), chapter(9), chapter(10), chapter(11)],
      inFlightBySource: new Map([['flamecomics', 1]]),
      sourceInFlightCap: 3
    })

    expect(picked.map(ch => ch.chapterNumber)).toEqual([9, 10])
  })

  it('orders the same chapterNumber by language so EN and FR chapter 1 fill together', () => {
    const picked = pickDownloadWave({
      pending: [
        chapter(2, { language: 'fr' }),
        chapter(1, { language: 'fr' }),
        chapter(1, { language: 'en' })
      ],
      sourceInFlightCap: 2
    })

    expect(picked.map(ch => `${ch.chapterNumber}:${ch.language}`)).toEqual(['1:en', '1:fr'])
  })

  it('skips rows that cannot be downloaded', () => {
    const picked = pickDownloadWave({
      pending: [
        chapter(1, { sourceId: null }),
        chapter(2)
      ]
    })

    expect(picked.map(ch => ch.chapterNumber)).toEqual([2])
  })

  it('does not spawn a full Manga wave from one Source when several Manga Import at once', () => {
    const pending = [
      chapter(1, { mangaId: 'manga-a' }),
      chapter(1, { mangaId: 'manga-b' }),
      chapter(2, { mangaId: 'manga-a' }),
      chapter(2, { mangaId: 'manga-b' }),
      chapter(3, { mangaId: 'manga-a' }),
      chapter(3, { mangaId: 'manga-b' }),
      chapter(4, { mangaId: 'manga-a' })
    ]

    const picked = pickDownloadWave({ pending })

    expect(picked.map(ch => `${ch.mangaId}:${ch.chapterNumber}`)).toEqual([
      'manga-a:1',
      'manga-b:1',
      'manga-a:2',
      'manga-b:2',
      'manga-a:3',
      'manga-b:3'
    ])
  })

  it('shares Source courtesy across Manga instead of filling one title first', () => {
    const pending = [
      ...Array.from({ length: 10 }, (_, i) => chapter(i + 1, { mangaId: 'manga-a' })),
      ...Array.from({ length: 10 }, (_, i) => chapter(100 + i, { mangaId: 'manga-b' }))
    ]

    const picked = pickDownloadWave({ pending })

    expect(picked.map(ch => `${ch.mangaId}:${ch.chapterNumber}`)).toEqual([
      'manga-a:1',
      'manga-b:100',
      'manga-a:2',
      'manga-b:101',
      'manga-a:3',
      'manga-b:102'
    ])
  })

  it('admits admin-priority Chapters ahead of Fill order', () => {
    const picked = pickDownloadWave({
      pending: [chapter(1), chapter(50, { id: 'ch-priority' }), chapter(2)],
      sourceInFlightCap: 2,
      priorityChapterIds: new Set(['ch-priority'])
    })

    expect(picked.map(ch => ch.id)).toEqual([
      'ch-priority',
      'ch-manga-a-1-en'
    ])
  })

  it('lets two Sources proceed in parallel', () => {
    const picked = pickDownloadWave({
      pending: [
        chapter(1, { mangaId: 'manga-a', sourceId: 'flamecomics' }),
        chapter(1, { mangaId: 'manga-b', sourceId: 'mangadex' }),
        chapter(2, { mangaId: 'manga-a', sourceId: 'flamecomics' }),
        chapter(2, { mangaId: 'manga-b', sourceId: 'mangadex' }),
        chapter(3, { mangaId: 'manga-a', sourceId: 'flamecomics' }),
        chapter(3, { mangaId: 'manga-b', sourceId: 'mangadex' }),
        chapter(4, { mangaId: 'manga-a', sourceId: 'flamecomics' })
      ]
    })

    expect(picked.map(ch => `${ch.sourceId}:${ch.chapterNumber}`)).toEqual([
      'flamecomics:1',
      'mangadex:1',
      'flamecomics:2',
      'mangadex:2',
      'flamecomics:3',
      'mangadex:3',
      'flamecomics:4'
    ])
  })

  it('skips a cooled-down Source so other Sources fill the wave', () => {
    const picked = pickDownloadWave({
      pending: [
        chapter(1, { mangaId: 'manga-a', sourceId: 'mangadex' }),
        chapter(2, { mangaId: 'manga-a', sourceId: 'mangadex' }),
        chapter(1, { mangaId: 'manga-b', sourceId: 'mangapill' }),
        chapter(2, { mangaId: 'manga-b', sourceId: 'mangapill' })
      ],
      blockedSourceIds: new Set(['mangadex'])
    })

    expect(picked.map(ch => `${ch.sourceId}:${ch.chapterNumber}`)).toEqual([
      'mangapill:1',
      'mangapill:2'
    ])
  })

  it('does not fill leftover Manga wave slots from a worse-ranked Source', () => {
    const pending = [
      ...Array.from({ length: 10 }, (_, i) => chapter(i + 1, {
        sourceId: 'mangahere',
        syncPriority: 0
      })),
      chapter(11, { sourceId: 'mangadex', syncPriority: 2 }),
      chapter(12, { sourceId: 'mangadex', syncPriority: 2 })
    ]

    const picked = pickDownloadWave({
      pending,
      mangaWaveSize: 10
    })

    expect(picked.map(ch => `${ch.sourceId}:${ch.chapterNumber}`)).toEqual(
      Array.from({ length: SOURCE_DOWNLOAD_IN_FLIGHT }, (_, i) => `mangahere:${i + 1}`)
    )
  })

  it('admits a worse-ranked Source once no better-ranked Pending remains', () => {
    const picked = pickDownloadWave({
      pending: [
        chapter(11, { sourceId: 'mangadex', syncPriority: 2 }),
        chapter(12, { sourceId: 'mangadex', syncPriority: 2 })
      ]
    })

    expect(picked.map(ch => `${ch.sourceId}:${ch.chapterNumber}`)).toEqual([
      'mangadex:11',
      'mangadex:12'
    ])
  })

  it('still admits a cooled-down Source when it is the only remaining work', () => {
    const picked = pickDownloadWave({
      pending: [
        chapter(1, { mangaId: 'manga-a', sourceId: 'mangapill' }),
        chapter(2, { mangaId: 'manga-a', sourceId: 'mangapill' }),
        chapter(3, { mangaId: 'manga-a', sourceId: 'mangapill' }),
        chapter(4, { mangaId: 'manga-a', sourceId: 'mangapill' })
      ],
      blockedSourceIds: new Set(['mangapill'])
    })

    expect(picked.map(ch => ch.chapterNumber)).toEqual([1, 2, 3, 4])
  })
})

describe('sourceAdmitDelaySeconds', () => {
  it('staggers later admits from a Source that already has work in flight', () => {
    expect(sourceAdmitDelaySeconds(0, 0)).toBe(0)
    expect(sourceAdmitDelaySeconds(0, 1)).toBe(10)
    expect(sourceAdmitDelaySeconds(1, 0)).toBe(10)
    expect(sourceAdmitDelaySeconds(2, 0)).toBe(20)
  })
})

describe('sourceDownloadSendDelaySeconds', () => {
  it('holds new Jobs behind a Source cooldown instead of sending them now', () => {
    expect(sourceDownloadSendDelaySeconds(0, 0, 600)).toBe(600)
    expect(sourceDownloadSendDelaySeconds(0, 1, 600)).toBe(610)
    expect(sourceDownloadSendDelaySeconds(2, 0, 600)).toBe(620)
  })

  it('keeps the courtesy stagger when the Source is not cooling', () => {
    expect(sourceDownloadSendDelaySeconds(0, 0)).toBe(0)
    expect(sourceDownloadSendDelaySeconds(2, 0)).toBe(20)
  })

  it('caps send delay so a delayed Job is still claimed before reclaim', () => {
    expect(sourceDownloadSendDelaySeconds(0, 0, 50_000)).toBe(MAX_DOWNLOAD_SEND_DELAY_SECONDS)
  })
})
