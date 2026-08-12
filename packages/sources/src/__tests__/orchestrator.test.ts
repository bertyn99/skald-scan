import { describe, it, expect, vi } from 'vitest'
import { SourceOrchestrator } from '../orchestrator'
import { MangaSourceRegistry } from '../registry'
import { MangaStatus } from '../constants'
import type { MangaSource } from '../interface'
import type {
  SourceSearchResult,
  SourceManga,
  SourceChapter,
  SourceChapterPage,
} from '../types'
import { SourceError } from '../types'

// ─── Mock source builder ───────────────────────────────────────────────────

interface MockSourceConfig {
  id: string
  name: string
  searchResults?: SourceSearchResult[]
  manga?: SourceManga
  chapters?: SourceChapter[]
  pages?: SourceChapterPage[]
  failSearch?: boolean
  failChapters?: boolean
  delayMs?: number
}

function createMockSource(config: MockSourceConfig): MangaSource {
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

  return {
    id: config.id,
    name: config.name,
    searchManga: vi.fn(async () => {
      if (config.delayMs) await sleep(config.delayMs)
      if (config.failSearch) throw new SourceError(`${config.id} search failed`, 'UPSTREAM_ERROR')
      return {
        data: config.searchResults ?? [],
        total: config.searchResults?.length ?? 0,
      }
    }),
    getManga: vi.fn(async () => {
      if (config.failSearch) throw new SourceError(`${config.id} getManga failed`, 'NOT_FOUND')
      return config.manga ?? {
        id: 'test',
        title: 'Test Manga',
        description: null,
        status: MangaStatus.Ongoing,
        tags: [],
        author: null,
        artist: null,
        coverUrl: null,
        translations: { titles: {}, descriptions: {}, altTitles: {}, tags: {} },
      }
    }),
    getMangaChapters: vi.fn(async () => {
      if (config.failChapters) throw new SourceError(`${config.id} chapters failed`, 'UPSTREAM_ERROR')
      return {
        data: config.chapters ?? [],
        total: config.chapters?.length ?? 0,
      }
    }),
    getChapterPages: vi.fn(async () => config.pages ?? []),
  }
}

function buildRegistry(...sources: MockSourceConfig[]): SourceOrchestrator {
  const reg = new MangaSourceRegistry()
  for (const cfg of sources) {
    reg.register(createMockSource(cfg))
  }
  return new SourceOrchestrator(reg)
}

// ─── searchManga ───────────────────────────────────────────────────────────

describe('SourceOrchestrator.searchManga()', () => {
  it('returns results from the first source in non-aggregate mode', async () => {
    const orch = buildRegistry(
      { id: 'source-a', name: 'Source A', searchResults: [{ id: '1', title: 'A1', description: null, coverUrl: null, status: null, tags: [] }] },
      { id: 'source-b', name: 'Source B', searchResults: [{ id: '2', title: 'B1', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const results = await orch.searchManga('test')
    expect(results).toHaveLength(1) // non-aggregate stops at first
    expect(results[0]!.sourceId).toBe('source-a')
  })

  it('aggregates results from all sources when aggregate=true', async () => {
    const orch = buildRegistry(
      { id: 'source-a', name: 'A', searchResults: [{ id: '1', title: 'A1', description: null, coverUrl: null, status: null, tags: [] }] },
      { id: 'source-b', name: 'B', searchResults: [{ id: '2', title: 'B1', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const results = await orch.searchManga('test', {}, { aggregate: true })
    expect(results).toHaveLength(2)
    expect(results.map(r => r.sourceId)).toEqual(['source-a', 'source-b'])
  })

  it('skips failed sources and tries the next', async () => {
    const orch = buildRegistry(
      { id: 'fail', name: 'Fail', failSearch: true },
      { id: 'ok', name: 'OK', searchResults: [{ id: '1', title: 'Found', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const results = await orch.searchManga('test')
    expect(results).toHaveLength(1)
    expect(results[0]!.sourceId).toBe('ok')
  })

  it('respects maxSources limit', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', searchResults: [{ id: '1', title: 'A', description: null, coverUrl: null, status: null, tags: [] }] },
      { id: 'b', name: 'B', searchResults: [{ id: '2', title: 'B', description: null, coverUrl: null, status: null, tags: [] }] },
      { id: 'c', name: 'C', searchResults: [{ id: '3', title: 'C', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const results = await orch.searchManga('test', {}, { aggregate: true, maxSources: 2 })
    expect(results).toHaveLength(2)
  })

  it('returns empty array when all sources fail', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', failSearch: true },
      { id: 'b', name: 'B', failSearch: true },
    )

    const results = await orch.searchManga('test')
    expect(results).toHaveLength(0)
  })
})

// ─── getManga ──────────────────────────────────────────────────────────────

describe('SourceOrchestrator.getManga()', () => {
  it('returns manga from first source that has it', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', searchResults: [], manga: undefined },
      { id: 'b', name: 'B', searchResults: [{ id: '1', title: 'B', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const result = await orch.getManga('test')
    expect(result).not.toBeNull()
    expect(result!.sourceId).toBe('b')
  })

  it('returns null when no source has the manga', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', searchResults: [] },
      { id: 'b', name: 'B', searchResults: [] },
    )

    const result = await orch.getManga('test')
    expect(result).toBeNull()
  })
})

// ─── getMangaChapters ──────────────────────────────────────────────────────

describe('SourceOrchestrator.getMangaChapters()', () => {
  it('prefers source with available chapters', async () => {
    const dmcaChapters: SourceChapter[] = [
      { id: 'c1', title: 'Ch1', chapterNumber: 1, language: 'en', pagesCount: 0, isUnavailable: true, scanlatorId: null, volume: null, externalUrl: null },
    ]
    const availableChapters: SourceChapter[] = [
      { id: 'c2', title: 'Ch2', chapterNumber: 2, language: 'en', pagesCount: 10, isUnavailable: false, scanlatorId: null, volume: null, externalUrl: null },
    ]

    const orch = buildRegistry(
      { id: 'dmca', name: 'DMCA Source', searchResults: [{ id: '1', title: 'T', description: null, coverUrl: null, status: null, tags: [] }], chapters: dmcaChapters },
      { id: 'ok', name: 'Available Source', searchResults: [{ id: '1', title: 'T', description: null, coverUrl: null, status: null, tags: [] }], chapters: availableChapters },
    )

    const result = await orch.getMangaChapters('test')
    expect(result).not.toBeNull()
    expect(result!.sourceId).toBe('ok') // prefers available chapters
  })

  it('falls back to DMCA source if no available chapters anywhere', async () => {
    const dmcaChapters: SourceChapter[] = Array.from({ length: 5 }, (_, i) => ({
      id: `c${i}`,
      title: `Ch${i}`,
      chapterNumber: i,
      language: 'en',
      pagesCount: 0,
      isUnavailable: true,
      scanlatorId: null,
      volume: null,
      externalUrl: null,
    }))
    const fewerDmca: SourceChapter[] = [dmcaChapters[0]!]

    const orch = buildRegistry(
      { id: 'fewer', name: 'Fewer DMCA', searchResults: [{ id: '1', title: 'T', description: null, coverUrl: null, status: null, tags: [] }], chapters: fewerDmca },
      { id: 'more', name: 'More DMCA', searchResults: [{ id: '1', title: 'T', description: null, coverUrl: null, status: null, tags: [] }], chapters: dmcaChapters },
    )

    const result = await orch.getMangaChapters('test')
    expect(result).not.toBeNull()
    // Both sources only have unavailable chapters → picks the one with most chapters
    expect(result!.data.length).toBeGreaterThanOrEqual(5)
  })

  it('returns null when all sources fail', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', searchResults: [{ id: '1', title: 'T', description: null, coverUrl: null, status: null, tags: [] }], failChapters: true },
      { id: 'b', name: 'B', searchResults: [] }, // no search results → skip
    )

    const result = await orch.getMangaChapters('test')
    // source-b has no search results, source-a fails chapters → bestResult is null
    expect(result).toBeNull()
  })
})

// ─── getChapterPages ───────────────────────────────────────────────────────

describe('SourceOrchestrator.getChapterPages()', () => {
  it('fetches pages from a specific source', async () => {
    const pages: SourceChapterPage[] = [
      { url: 'https://cdn.example.com/page1.jpg' },
      { url: 'https://cdn.example.com/page2.jpg' },
    ]
    const orch = buildRegistry(
      { id: 'mangadex', name: 'MangaDex', pages },
    )

    const result = await orch.getChapterPages('mangadex', 'manga-id', 'chapter-id')
    expect(result).not.toBeNull()
    expect(result!.data).toHaveLength(2)
    expect(result!.data[0]!.url).toContain('page1')
  })

  it('throws for unknown source', async () => {
    const orch = buildRegistry()
    await expect(orch.getChapterPages('unknown', 'manga', 'chapter')).rejects.toThrow('Unknown source')
  })
})

// ─── Circuit breaker / NOT_FOUND ───────────────────────────────────────────

describe('SourceOrchestrator circuit breaker', () => {
  it('does not trip circuit breaker on NOT_FOUND errors', async () => {
    const notFoundSource: MangaSource = {
      id: 'missing',
      name: 'Missing',
      searchManga: vi.fn(async () => {
        throw new SourceError('not found', 'NOT_FOUND')
      }),
      getManga: vi.fn(async () => {
        throw new SourceError('not found', 'NOT_FOUND')
      }),
      getMangaChapters: vi.fn(async () => {
        throw new SourceError('not found', 'NOT_FOUND')
      }),
      getChapterPages: vi.fn(async () => {
        throw new SourceError('not found', 'NOT_FOUND')
      })
    }

    const okSource = createMockSource({
      id: 'ok',
      name: 'OK',
      searchResults: [{ id: '1', title: 'Found', description: null, coverUrl: null, status: null, tags: [] }]
    })

    const reg = new MangaSourceRegistry()
    reg.register(notFoundSource)
    reg.register(okSource)
    const orch = new SourceOrchestrator(reg, { circuitBreakerThreshold: 3 })

    // Repeated NOT_FOUND must not trip the breaker
    for (let i = 0; i < 5; i++) {
      await orch.searchManga('test', {}, { aggregate: true })
    }

    expect(notFoundSource.searchManga).toHaveBeenCalledTimes(5)
    expect(okSource.searchManga).toHaveBeenCalledTimes(5)
  })
})

// ─── OrchestratorOptions.sources filter ────────────────────────────────────

describe('OrchestratorOptions.sources', () => {
  it('filters to specific sources', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', searchResults: [{ id: '1', title: 'A', description: null, coverUrl: null, status: null, tags: [] }] },
      { id: 'b', name: 'B', searchResults: [{ id: '2', title: 'B', description: null, coverUrl: null, status: null, tags: [] }] },
      { id: 'c', name: 'C', searchResults: [{ id: '3', title: 'C', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const results = await orch.searchManga('test', {}, { sources: ['c', 'a'], aggregate: true })
    expect(results.map(r => r.sourceId)).toEqual(['c', 'a'])
  })

  it('ignores unknown source ids in filter', async () => {
    const orch = buildRegistry(
      { id: 'a', name: 'A', searchResults: [{ id: '1', title: 'A', description: null, coverUrl: null, status: null, tags: [] }] },
    )

    const results = await orch.searchManga('test', {}, { sources: ['a', 'nonexistent'], aggregate: true })
    expect(results).toHaveLength(1) // 'nonexistent' filtered out
  })
})
