// E2E tests that hit real provider APIs.
//
// These are skipped by default. Run with:
//   RUN_E2E=true pnpm --filter @skald-scan/sources test -- src/__tests__/e2e.test.ts
//
// Each test targets one provider and makes a real search request. If the
// provider's API is down or has changed, the test will fail — that's expected
// and should prompt a selector/API fix.
//
// Note: some providers are behind Cloudflare (MangaKakalot) or may be
// region-blocked. These tests may fail from server environments. Tag a test
// with `.skipIf` if the provider is known to be unreliable.

import { describe, it, expect } from 'vitest'
import { BUILTIN_SOURCES } from '../builtins'
import { SourceOrchestrator, type AggregatedResult } from '../orchestrator'
import { createDefaultRegistry } from '../registry'
import type { SourceSearchResult } from '../types'

const RUN_E2E = process.env.RUN_E2E === 'true' || process.env.RUN_E2E === '1'

// Build orchestrator with all 10 built-in providers
const registry = createDefaultRegistry(BUILTIN_SOURCES)
const orch = new SourceOrchestrator(registry)

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Assert that at least one source returned results for the query. */
function expectSomeResults(results: AggregatedResult<SourceSearchResult[]>[]): void {
  const withData = results.filter(r => r.data.length > 0)
  expect(withData.length, 'At least one source should return results').toBeGreaterThan(0)
}

/** Assert that a specific source is present and returned results. */
function expectSourceHasResults(
  results: AggregatedResult<SourceSearchResult[]>[],
  sourceId: string,
): void {
  const sourceResult = results.find(r => r.sourceId === sourceId)
  expect(sourceResult, `Source '${sourceId}' should be in results`).toBeDefined()
  if (sourceResult) {
    expect(sourceResult.data.length, `Source '${sourceId}' should have results`).toBeGreaterThan(0)
  }
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe.skipIf(!RUN_E2E)('E2E: Provider search', () => {
  const QUERY = 'Pandora Hearts'

  it('MangaDex returns search results', async () => {
    const results = await orch.searchManga(QUERY, { limit: 5 }, {
      sources: ['mangadex'],
      aggregate: true,
    })
    expectSourceHasResults(results, 'mangadex')
  }, 15_000)

  it('AniList returns search results', async () => {
    const results = await orch.searchManga(QUERY, { limit: 5 }, {
      sources: ['anilist'],
      aggregate: true,
    })
    expectSourceHasResults(results, 'anilist')
  }, 15_000)

  it('ComicK returns search results', async () => {
    const results = await orch.searchManga(QUERY, { limit: 5 }, {
      sources: ['comick'],
      aggregate: true,
    })
    expectSourceHasResults(results, 'comick')
  }, 15_000)

  it('WeebCentral returns search results', async () => {
    const results = await orch.searchManga(QUERY, { limit: 5 }, {
      sources: ['weebcentral'],
      aggregate: true,
    })
    expectSourceHasResults(results, 'weebcentral')
  }, 15_000)

  it('AsuraScans search endpoint is reachable', async () => {
    const results = await orch.searchManga(QUERY, { limit: 5 }, {
      sources: ['asurascans'],
      aggregate: true,
    })
    // AsuraScans is manhwa-focused; Pandora Hearts may not be in catalog
    // Just check the source didn't crash
    expect(results.find(r => r.sourceId === 'asurascans')).toBeDefined()
  }, 20_000)

  it('MangaPill returns search results', async () => {
    const results = await orch.searchManga(QUERY, { limit: 5 }, {
      sources: ['mangapill'],
      aggregate: true,
    })
    expectSourceHasResults(results, 'mangapill')
  }, 15_000)
})

describe.skipIf(!RUN_E2E)('E2E: Orchestrator fallback', () => {
  it('aggregated search returns results from multiple sources', async () => {
    const results = await orch.searchManga('one piece', { limit: 3 }, {
      aggregate: true,
      sources: ['mangadex', 'anilist', 'comick'],
    })

    expectSomeResults(results)
    // At least 2 of the 3 sources should respond for a popular title
    const responding = results.filter(r => r.data.length > 0)
    expect(responding.length).toBeGreaterThanOrEqual(2)
  }, 30_000)

  it('getManga returns from first available source', async () => {
    const result = await orch.getManga('Pandora Hearts', {
      sources: ['mangadex', 'anilist'],
    })

    expect(result).not.toBeNull()
    expect(result!.data.title).toBeTruthy()
    expect(['mangadex', 'anilist']).toContain(result!.sourceId)
  }, 20_000)
})

describe.skipIf(!RUN_E2E)('E2E: MangaDex full flow', () => {
  it('search → getManga → getMangaChapters → getChapterPages', async () => {
    // 1. Search
    const searchResults = await orch.searchManga('Pandora Hearts', { limit: 1 }, {
      sources: ['mangadex'],
    })
    expect(searchResults.length).toBeGreaterThan(0)
    const mangaId = searchResults[0]!.data[0]!.id

    // 2. Get manga info
    const manga = await orch.getManga('Pandora Hearts', { sources: ['mangadex'] })
    expect(manga).not.toBeNull()
    expect(manga!.data.title).toBeTruthy()

    // 3. Get chapters (may be DMCA'd)
    const chapters = await orch.getMangaChapters("Pandora Hearts")
    // Pandora Hearts is heavily DMCA'd on MangaDex — chapters may all be unavailable
    // We just check the request doesn't crash
    expect(chapters).not.toBeNull()

    // 4. If there are available chapters, try pages
    if (chapters && chapters.data.some(c => !c.isUnavailable && c.pagesCount > 0)) {
      const availableChapter = chapters.data.find(c => !c.isUnavailable)!
      const pages = await orch.getChapterPages('mangadex', mangaId, availableChapter.id)
      expect(pages).not.toBeNull()
      expect(pages!.data.length).toBeGreaterThan(0)
    }
  }, 30_000)
})
