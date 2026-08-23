import { describe, expect, it, vi } from 'vitest'

import { MangaStatus } from '../constants'
import {
  discoverFallbackCandidates,
  expandSearchQueries
} from '../fallback-discovery'
import { buildLocalInventory } from '../match-score'
import type { SourceManga, SourceSearchResult } from '../types'

function hit(overrides: Partial<SourceSearchResult> & Pick<SourceSearchResult, 'id' | 'title'>): SourceSearchResult {
  return {
    description: null,
    coverUrl: null,
    status: MangaStatus.Ongoing,
    tags: [],
    ...overrides
  }
}

function mangaFromHit(result: SourceSearchResult): SourceManga {
  return {
    id: result.id,
    title: result.title,
    description: result.description,
    status: result.status ?? MangaStatus.Ongoing,
    tags: result.tags,
    author: result.author ?? null,
    artist: null,
    coverUrl: result.coverUrl,
    translations: {
      titles: { en: result.title },
      descriptions: result.description ? { en: result.description } : {},
      altTitles: {},
      tags: {}
    }
  }
}

describe('expandSearchQueries', () => {
  it('prefers canonical original title then display title, unique case-insensitively', () => {
    expect(expandSearchQueries('Solo Leveling', '나 혼자만 레벨업')).toEqual([
      '나 혼자만 레벨업',
      'Solo Leveling'
    ])
    expect(expandSearchQueries('Solo Leveling', 'solo leveling')).toEqual(['solo leveling'])
  })
})

describe('discoverFallbackCandidates', () => {
  const local = buildLocalInventory({
    title: 'Star-Fostered Swordmaster',
    description: 'A swordmaster reborn into a noble family.'
  })

  it('returns High for exact match-key and Mid for similar title after enrich', async () => {
    const exact = hit({
      id: 'exact-match',
      title: 'Star-Fostered Swordmaster',
      description: 'A swordmaster reborn into a noble family.'
    })
    const near = hit({
      id: 'near-match',
      title: 'Star-Embracing Swordmaster',
      description: null
    })

    const getManga = vi.fn(async (_sourceId: string, sourceMangaId: string) => {
      if (sourceMangaId === 'near-match') {
        return mangaFromHit(hit({
          id: 'near-match',
          title: 'Star-Embracing Swordmaster',
          description: 'A swordmaster reborn into a noble family and trains hard.'
        }))
      }
      return mangaFromHit(exact)
    })

    const result = await discoverFallbackCandidates(
      {
        local,
        searchQueries: ['Star-Fostered Swordmaster'],
        existingSourceIds: []
      },
      {
        searchManga: async () => [{
          sourceId: 'comick',
          sourceName: 'ComicK',
          durationMs: 1,
          data: [exact, near]
        }],
        getManga,
        isFullSource: (sourceId) => sourceId !== 'anilist'
      }
    )

    expect(result.high).toHaveLength(1)
    expect(result.high[0]!.payload.sourceMangaId).toBe('exact-match')
    expect(result.high[0]!.payload.tier).toBe('high')
    expect(result.high[0]!.payload.sourceName).toBe('ComicK')
    expect(result.mid.some((row) => row.sourceMangaId === 'near-match' && row.tier === 'mid')).toBe(true)
    expect(getManga).toHaveBeenCalled()
  })

  it('skips metadata-only Sources and already-linked Source ids', async () => {
    const getManga = vi.fn()

    const result = await discoverFallbackCandidates(
      {
        local,
        searchQueries: ['Star-Fostered Swordmaster'],
        existingSourceIds: ['comick']
      },
      {
        searchManga: async () => [
          {
            sourceId: 'anilist',
            sourceName: 'AniList',
            durationMs: 1,
            data: [hit({
              id: 'anilist:1',
              title: 'Star-Fostered Swordmaster',
              description: 'Same description'
            })]
          },
          {
            sourceId: 'comick',
            sourceName: 'ComicK',
            durationMs: 1,
            data: [hit({
              id: 'already-linked',
              title: 'Star-Fostered Swordmaster',
              description: 'Same description'
            })]
          }
        ],
        getManga,
        isFullSource: (sourceId) => sourceId !== 'anilist'
      }
    )

    expect(result.high).toEqual([])
    expect(result.mid).toEqual([])
    expect(getManga).not.toHaveBeenCalled()
  })

  it('resolves chapter counts for review candidates when search omits them', async () => {
    const near = hit({
      id: 'near-match',
      title: 'Star-Embracing Swordmaster',
      description: 'A swordmaster reborn into a noble family and trains hard.'
    })

    const getMangaChapters = vi.fn(async () => ({ total: 142 }))

    const result = await discoverFallbackCandidates(
      {
        local,
        searchQueries: ['Star-Embracing Swordmaster'],
        existingSourceIds: []
      },
      {
        searchManga: async () => [{
          sourceId: 'mangahere',
          sourceName: 'MangaHere',
          durationMs: 1,
          data: [near]
        }],
        getManga: vi.fn(),
        getMangaChapters,
        isFullSource: () => true
      }
    )

    expect(result.mid).toHaveLength(1)
    expect(result.mid[0]).toMatchObject({
      sourceName: 'MangaHere',
      chapterCount: 142
    })
    expect(getMangaChapters).toHaveBeenCalledWith('mangahere', 'near-match')
  })
})
