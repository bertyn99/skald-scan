/**
 * Cross-source identity test for "The Stellar Swordmaster" / 별을 품은 소드마스터.
 *
 * Run against live APIs:
 *   RUN_E2E=true pnpm --filter @skald-scan/sources test -- src/__tests__/stellar-swordmaster.match.test.ts
 */

import { describe, expect, it } from 'vitest'
import { normalizeMatchKey, pickOriginalTitle } from '@skald-scan/shared'

import { BUILTIN_SOURCES } from '../builtins'
import { AsuraScansSource } from '../providers/asurascans/index'
import { OlympusXYZSource } from '../providers/olympusxyz/index'
import { createDefaultRegistry } from '../registry'
import type { SourceSearchResult } from '../types'
import { finalizeSearchResults } from '../utils/search'

const RUN_E2E = process.env.RUN_E2E === 'true' || process.env.RUN_E2E === '1'

const SEARCH_QUERIES = [
  'stellar swordmaster',
  'star embracing swordmaster',
  'byeol swordmaster',
  '별을 품은 소드마스터'
]

const KNOWN_EN_TITLES = [
  'the stellar swordmaster',
  'star-embracing swordmaster',
  'star embracing swordmaster',
  'star-fostered swordmaster',
  'star fostered swordmaster',
  'byeol eul pumeun swordmaster'
]

interface EnrichedHit {
  sourceId: string
  sourceName: string
  id: string
  title: string
  localeTitles: Record<string, string>
  originalTitle: string | null
  originalLang: string | null
  matchKey: string | null
  chapterCount: number | null
}

function enrichResult(
  sourceId: string,
  sourceName: string,
  result: SourceSearchResult
): EnrichedHit {
  const localeTitles = result.localeTitles ?? {}
  const { title: originalTitle, lang: originalLang } = pickOriginalTitle(localeTitles)
  const matchKey = normalizeMatchKey(originalTitle) ?? normalizeMatchKey(result.title)

  return {
    sourceId,
    sourceName,
    id: result.id,
    title: result.title,
    localeTitles,
    originalTitle,
    originalLang,
    matchKey,
    chapterCount: result.chapterCount ?? null
  }
}

function isStellarSwordmasterHit(hit: EnrichedHit): boolean {
  const titleLower = hit.title.toLowerCase()
  if (KNOWN_EN_TITLES.some(t => titleLower.includes(t.replace(/-/g, ' ')) || titleLower.includes(t))) {
    return true
  }
  if (titleLower.includes('stellar') && titleLower.includes('sword')) return true
  if (titleLower.includes('star') && titleLower.includes('swordmaster')) return true
  if (hit.localeTitles.ko?.includes('별을') || hit.localeTitles.ja?.includes('별을')) return true
  if (hit.originalTitle?.includes('별을')) return true
  return false
}

function groupByMatchKey(hits: EnrichedHit[]): Map<string, EnrichedHit[]> {
  const groups = new Map<string, EnrichedHit[]>()
  for (const hit of hits) {
    const key = hit.matchKey ?? `title:${normalizeMatchKey(hit.title) ?? hit.id}`
    const bucket = groups.get(key) ?? []
    bucket.push(hit)
    groups.set(key, bucket)
  }
  return groups
}

function printReport(hits: EnrichedHit[], groups: Map<string, EnrichedHit[]>): void {
  console.log('\n── Stellar Swordmaster cross-source report ──')
  console.log(`Hits: ${hits.length} across ${new Set(hits.map(h => h.sourceId)).size} sources`)
  console.log(`Match groups: ${groups.size}\n`)

  for (const hit of hits) {
    console.log(`[${hit.sourceId}] ${hit.title}`)
    console.log(`  locales: ${JSON.stringify(hit.localeTitles)}`)
    console.log(`  original: ${hit.originalTitle ?? '—'} (${hit.originalLang ?? '—'})`)
    console.log(`  matchKey: ${hit.matchKey ?? '—'}`)
    console.log(`  chapters: ${hit.chapterCount ?? '—'}`)
    console.log()
  }

  console.log('── Groups ──')
  for (const [key, members] of groups) {
    console.log(`\n${key} (${members.length} sources)`)
    for (const m of members) {
      console.log(`  - [${m.sourceId}] ${m.title}`)
    }
  }
  console.log()
}

describe.skipIf(!RUN_E2E)('E2E: AsuraScans + OlympusXYZ probe', () => {
  it('searches for Stellar Swordmaster variants', async () => {
    const sources = [
      { id: 'asurascans', source: new AsuraScansSource() },
      { id: 'olympusxyz', source: new OlympusXYZSource() }
    ]

    for (const { id, source } of sources) {
      console.log(`\n── ${id} ──`)
      for (const query of ['stellar swordmaster', 'star embracing', 'swordmaster']) {
        const { data, total } = await source.searchManga(query, { limit: 25 })
        const finalized = finalizeSearchResults(data)
        const relevant = finalized.filter(r =>
          /stellar|star.+sword|embracing|fostered|byeol/i.test(r.title)
        )
        console.log(`query "${query}": ${total} total, ${relevant.length} relevant`)
        for (const hit of relevant.slice(0, 5)) {
          const picked = pickOriginalTitle(hit.localeTitles ?? {})
          console.log(`  - ${hit.title}`)
          console.log(`    locales: ${JSON.stringify(hit.localeTitles)}`)
          console.log(`    matchKey: ${normalizeMatchKey(picked.title) ?? normalizeMatchKey(hit.title)}`)
          console.log(`    chapters: ${hit.chapterCount ?? '—'}`)
        }
      }
    }
  }, 90_000)
})

describe.skipIf(!RUN_E2E)('E2E: Stellar Swordmaster cross-source matching', () => {
  it('finds the same webtoon across sources and groups by matchKey', async () => {
    const registry = createDefaultRegistry(BUILTIN_SOURCES)
    const sources = registry.listByPriority()
    const allHits: EnrichedHit[] = []
    const seen = new Set<string>()

    for (const query of SEARCH_QUERIES) {
      const settled = await Promise.allSettled(
        sources.map(async (source) => {
          const { data } = await source.searchManga(query, { limit: 8 })
          return { source, data: finalizeSearchResults(data) }
        })
      )

      for (const result of settled) {
        if (result.status !== 'fulfilled') continue
        const { source, data } = result.value
        for (const item of data) {
          const hit = enrichResult(source.id, source.name, item)
          if (!isStellarSwordmasterHit(hit)) continue
          const dedupeKey = `${hit.sourceId}:${hit.id}`
          if (seen.has(dedupeKey)) continue
          seen.add(dedupeKey)
          allHits.push(hit)
        }
      }
    }

    printReport(allHits, groupByMatchKey(allHits))

    expect(allHits.length, 'Should find Stellar Swordmaster on at least one source').toBeGreaterThan(0)

    const withKoOriginal = allHits.filter(h =>
      h.originalTitle?.includes('별을')
      || h.localeTitles.ko?.includes('별을')
      || Object.values(h.localeTitles).some(t => t.includes('별을'))
    )
    const groups = groupByMatchKey(allHits)
    const koMatchKey = withKoOriginal[0]?.matchKey

    if (koMatchKey) {
      const sameGroup = groups.get(koMatchKey) ?? []
      console.log(`Korean canonical matchKey: ${koMatchKey}`)
      console.log(`Sources in Korean group: ${sameGroup.map(h => h.sourceId).join(', ')}`)
    }

    // At least 2 sources should find it (realistic for a popular manhwa)
    expect(new Set(allHits.map(h => h.sourceId)).size).toBeGreaterThanOrEqual(2)

    // English-only search hits cannot share the Korean matchKey without detail enrichment.
    if (withKoOriginal.length > 0 && koMatchKey) {
      const englishOnlyHits = allHits.filter(h =>
        !Object.values(h.localeTitles).some(t => t.includes('별을'))
        && !(h.originalTitle?.includes('별을'))
      )
      const englishGroupedWithKo = englishOnlyHits.filter(h => h.matchKey === koMatchKey)
      console.log(`English hits sharing Korean matchKey: ${englishOnlyHits.length > 0 ? `${englishGroupedWithKo.length}/${englishOnlyHits.length}` : 'n/a'}`)

      const romanizedKoHits = allHits.filter(h =>
        h.matchKey === normalizeMatchKey('Byeol eul Pumeun Swordmaster')
        || h.localeTitles['ko-ro'] != null
      )
      console.log(`Romanized Korean hits: ${romanizedKoHits.map(h => h.sourceId).join(', ') || 'none'}`)
    }

    // MangaDex + AniList should both find it for this popular manhwa
    const coreSources = ['mangadex', 'anilist']
    for (const sourceId of coreSources) {
      expect(
        allHits.some(h => h.sourceId === sourceId),
        `Expected ${sourceId} to return Stellar Swordmaster`
      ).toBe(true)
    }
  }, 120_000)
})

describe('Stellar Swordmaster match-key unit checks', () => {
  it('normalizes English title variants differently without Korean original', () => {
    const keys = [
      'The Stellar Swordmaster',
      'Star-Embracing Swordmaster',
      'Star-Fostered Swordmaster'
    ].map(t => normalizeMatchKey(t))

    expect(new Set(keys).size).toBe(3)
  })

  it('Korean original unifies identity', () => {
    const koKey = normalizeMatchKey('별을 품은 소드마스터')
    expect(koKey).toBe('별을품은소드마스터')
    expect(normalizeMatchKey('The Stellar Swordmaster')).not.toBe(koKey)
  })

  it('pickOriginalTitle prefers ko when present in localeTitles', () => {
    const picked = pickOriginalTitle({
      en: 'Star-Embracing Swordmaster',
      ko: '별을 품은 소드마스터'
    })
    expect(picked.lang).toBe('ko')
    expect(picked.title).toBe('별을 품은 소드마스터')
    expect(normalizeMatchKey(picked.title)).toBe('별을품은소드마스터')
  })
})
