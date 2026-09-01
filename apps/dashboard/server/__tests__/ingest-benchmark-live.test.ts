import { describe, expect, it } from 'vitest'

import { runIngestStorageBenchmark } from '../utils/ingest-storage-benchmark'

const BENCHMARK_SOURCE_CHAPTERS = [
  {
    label: 'One Piece ch.1',
    sourceId: 'mangapill',
    sourceChapterId: '2-10001000/one-piece-chapter-1',
    pageLimit: 3
  },
  {
    label: 'One Piece ch.2',
    sourceId: 'mangapill',
    sourceChapterId: '2-10002000/one-piece-chapter-2',
    pageLimit: 3
  },
  {
    label: 'Psyren ch.1',
    sourceId: 'mangahere',
    sourceChapterId: 'psyren/v01/c001',
    pageLimit: 3
  },
  {
    label: 'Psyren ch.2',
    sourceId: 'mangahere',
    sourceChapterId: 'psyren/v01/c002',
    pageLimit: 3
  }
] as const

const RUN_LIVE = process.env.INGEST_BENCHMARK_LIVE === '1'

describe.skipIf(!RUN_LIVE)('ingest storage benchmark (live)', () => {
  it('compares ingest profiles across 2 One Piece + 2 Psyren chapters', async () => {
    const result = await runIngestStorageBenchmark({
      sourceChapters: [...BENCHMARK_SOURCE_CHAPTERS],
      profiles: [
        'current',
        'original-only',
        'webp-full',
        'webp-q80-method6',
        'webp-q83-method6',
        'webp-q85-method6',
        'webp-q90-method4',
        'webp-q90-method5',
        'webp-q90-method6'
      ]
    })

    expect(result.pages).toHaveLength(12)

    const byChapter = new Map<string, { sourceBytes: number, profiles: Record<string, number> }>()
    for (const page of result.pages) {
      const label = page.chapterLabel ?? 'unknown'
      const entry = byChapter.get(label) ?? { sourceBytes: 0, profiles: {} }
      entry.sourceBytes += page.sourceBytes
      for (const profile of page.profiles) {
        entry.profiles[profile.profileId] = (entry.profiles[profile.profileId] ?? 0) + profile.totalBytes
      }
      byChapter.set(label, entry)
    }

    const WEBP_IDS = [
      'webp-full',
      'webp-q80-method6',
      'webp-q83-method6',
      'webp-q85-method6',
      'webp-q90-method4',
      'webp-q90-method5',
      'webp-q90-method6'
    ] as const

    const chapterTotals = [...byChapter.entries()].map(([label, totals]) => {
      const original = totals.profiles['original-only'] ?? totals.sourceBytes
      const webp: Record<string, { bytes: number, vsOriginal: number | null }> = {}
      for (const id of WEBP_IDS) {
        const bytes = totals.profiles[id] ?? 0
        webp[id] = { bytes, vsOriginal: percentSaved(original, bytes) }
      }
      return {
        label,
        sourceBytes: totals.sourceBytes,
        currentBytes: totals.profiles.current ?? 0,
        originalOnlyBytes: original,
        originalOnlyVsCurrent: percentSaved(totals.profiles.current, original),
        webp
      }
    })

    // eslint-disable-next-line no-console
    console.log(JSON.stringify({
      summary: result.summary,
      chapterTotals,
      pagesSampled: result.pages.length
    }, null, 2))

    const current = result.summary.profiles.find(profile => profile.profileId === 'current')
    const originalOnly = result.summary.profiles.find(profile => profile.profileId === 'original-only')
    const webpQ80M6 = result.summary.profiles.find(profile => profile.profileId === 'webp-q80-method6')
    const webpQ83M6 = result.summary.profiles.find(profile => profile.profileId === 'webp-q83-method6')
    const webpQ85M6 = result.summary.profiles.find(profile => profile.profileId === 'webp-q85-method6')
    const webpQ90M4 = result.summary.profiles.find(profile => profile.profileId === 'webp-q90-method4')
    const webpQ90M5 = result.summary.profiles.find(profile => profile.profileId === 'webp-q90-method5')

    expect(current?.avgTotalBytes).toBeGreaterThan(0)
    expect(originalOnly?.avgTotalBytes).toBeLessThan(current!.avgTotalBytes)
    expect(webpQ80M6?.avgTotalBytes).toBeGreaterThan(0)
    expect(webpQ83M6?.avgTotalBytes).toBeGreaterThan(0)
    expect(webpQ85M6?.avgTotalBytes).toBeGreaterThan(0)
    expect(webpQ90M4?.avgTotalBytes).toBeGreaterThan(0)
    expect(webpQ90M5?.avgTotalBytes).toBeGreaterThan(0)
  }, 480000)
})

function percentSaved(baseline: number | undefined, candidate: number | undefined): number | null {
  if (!baseline || candidate == null) {
    return null
  }
  return Number((((baseline - candidate) / baseline) * 100).toFixed(1))
}
