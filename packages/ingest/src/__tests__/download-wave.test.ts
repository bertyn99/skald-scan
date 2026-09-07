import { describe, expect, it, vi } from 'vitest'

vi.mock('../utils/chapter-operations.ts', () => ({
  purgeChapterPartialPages: vi.fn(),
  purgeR2BaseKeys: vi.fn(),
  purgeChapterStorage: vi.fn()
}))

vi.mock('../utils/media-image.ts', () => ({
  storeIngestedPage: vi.fn(),
  pageVariantR2Keys: () => []
}))

vi.mock('../utils/jsquash-init.ts', () => ({
  ensureJsquashInit: vi.fn(),
  resetJsquashInit: vi.fn()
}))

import {
  MAX_DOWNLOAD_SEND_DELAY_SECONDS,
  pickDownloadWave,
  sourceDownloadSendDelaySeconds
} from '../utils/download-wave.ts'

function chapter(
  chapterNumber: number,
  extras?: { id?: string, language?: string, sourceId?: string | null, mangaId?: string }
) {
  const language = extras?.language ?? 'en'
  const mangaId = extras?.mangaId ?? 'manga-a'
  return {
    id: extras?.id ?? `ch-${mangaId}-${chapterNumber}-${language}`,
    mangaId,
    chapterNumber,
    language,
    sourceId: extras?.sourceId === undefined ? 'mangadex' : extras.sourceId,
    sourceChapterId: `src-${chapterNumber}-${language}`
  }
}

describe('pickDownloadWave', () => {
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

    expect(picked.map(ch => ch.chapterNumber)).toEqual([1, 2, 3])
  })
})

describe('sourceDownloadSendDelaySeconds', () => {
  it('holds new Jobs behind a Source cooldown instead of sending them now', () => {
    expect(sourceDownloadSendDelaySeconds(0, 0, 600)).toBe(600)
    expect(sourceDownloadSendDelaySeconds(0, 1, 600)).toBe(610)
    expect(sourceDownloadSendDelaySeconds(2, 0, 600)).toBe(620)
  })

  it('caps send delay so a delayed Job is still claimed before reclaim', () => {
    expect(sourceDownloadSendDelaySeconds(0, 0, 50_000)).toBe(MAX_DOWNLOAD_SEND_DELAY_SECONDS)
  })
})
