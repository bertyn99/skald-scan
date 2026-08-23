import { describe, expect, it } from 'vitest'

import { MangaStatus } from '../constants'
import type { MangaSource } from '../interface'
import { createSources } from '../sources'
import { SourceError, type SourceChapter, type SourceChapterPage, type SourceManga, type SourceSearchResult } from '../types'

function hit(overrides: Partial<SourceSearchResult> & Pick<SourceSearchResult, 'id' | 'title'>): SourceSearchResult {
  return {
    description: null,
    coverUrl: null,
    status: MangaStatus.Ongoing,
    tags: [],
    ...overrides
  }
}

function fakeSource(config: {
  id: string
  name?: string
  search?: SourceSearchResult[]
  searchError?: Error
  manga?: SourceManga
  chapters?: SourceChapter[]
  chaptersFail?: boolean
  pages?: SourceChapterPage[]
}): MangaSource {
  return {
    id: config.id,
    name: config.name ?? config.id,
    searchManga: async () => {
      if (config.searchError) throw config.searchError
      return { data: config.search ?? [], total: config.search?.length ?? 0 }
    },
    getManga: async () => config.manga ?? {
      id: '1',
      title: config.search?.[0]?.title ?? 'Unknown',
      description: null,
      status: MangaStatus.Ongoing,
      tags: [],
      author: null,
      artist: null,
      coverUrl: null,
      translations: { titles: { en: config.search?.[0]?.title ?? 'Unknown' }, descriptions: {}, altTitles: {}, tags: {} }
    },
    getMangaChapters: async () => {
      if (config.chaptersFail) {
        throw new SourceError('no chapters', 'NOT_FOUND')
      }
      const data = config.chapters ?? []
      return { data, total: data.length }
    },
    getChapterPages: async () => config.pages ?? []
  }
}

describe('createSources().search', () => {
  it('returns a FlameComics-only group when no identity-trusted Source hits', async () => {
    const sources = createSources({
      origins: [{
        kind: 'content',
        source: fakeSource({
          id: 'flamecomics',
          name: 'Flame Comics',
          search: [hit({ id: 'tbate', title: 'The Beginning After the End' })]
        })
      }]
    })

    const result = await sources.search('The Beginning After the End')
    expect(result.groups).toHaveLength(1)
    expect(result.groups[0]!.entries).toHaveLength(1)
    expect(result.groups[0]!.entries[0]!.sourceId).toBe('flamecomics')
  })

  it('groups MangaDex with FlameComics and omits AniList from pickable listings', async () => {
    const sources = createSources({
      origins: [
        {
          kind: 'content',
          source: fakeSource({
            id: 'flamecomics',
            search: [hit({ id: 'fc-1', title: 'Pandora Hearts', author: 'Jun Mochizuki', startYear: 2006 })]
          })
        },
        {
          kind: 'content',
          source: fakeSource({
            id: 'mangadex',
            search: [hit({
              id: 'md-1',
              title: 'Pandora Hearts',
              author: 'Jun Mochizuki',
              startYear: 2006,
              localeTitles: { ja: 'パンドラハーツ', en: 'Pandora Hearts' }
            })]
          })
        },
        {
          kind: 'metadata',
          source: fakeSource({
            id: 'anilist',
            search: [hit({
              id: 'al-1',
              title: 'Pandora Hearts',
              author: 'Jun Mochizuki',
              startYear: 2006,
              localeTitles: { ja: 'パンドラハーツ', en: 'Pandora Hearts' }
            })]
          })
        }
      ]
    })

    const result = await sources.search('Pandora Hearts')
    expect(result.groups).toHaveLength(1)
    const ids = result.groups[0]!.entries.map(e => e.sourceId).sort()
    expect(ids).toEqual(['flamecomics', 'mangadex'])
    expect(result.groups[0]!.originalTitle).toBe('パンドラハーツ')
  })

  it('throws INVALID_QUERY for a blank search', async () => {
    const sources = createSources({ origins: [] })
    await expect(sources.search('   ')).rejects.toMatchObject({ code: 'INVALID_QUERY' })
  })

  it('does not offer an AniList-only hit as an Import pick', async () => {
    const sources = createSources({
      origins: [{
        kind: 'metadata',
        source: fakeSource({
          id: 'anilist',
          search: [hit({ id: 'al-1', title: 'Pandora Hearts' })]
        })
      }]
    })

    const result = await sources.search('Pandora Hearts')
    expect(result.groups).toEqual([])
    expect(result.batches).toEqual([])
  })

  it('keeps a successful Content Source when another Content Source fails', async () => {
    const sources = createSources({
      origins: [
        {
          kind: 'content',
          source: fakeSource({
            id: 'flamecomics',
            search: [hit({ id: 'fc-1', title: 'Pandora Hearts' })]
          })
        },
        {
          kind: 'content',
          source: fakeSource({
            id: 'comick',
            searchError: new SourceError('ComicK down', 'UPSTREAM_ERROR')
          })
        }
      ]
    })

    const result = await sources.search('Pandora Hearts')
    expect(result.groups[0]!.entries.map(e => e.sourceId)).toEqual(['flamecomics'])
    expect(result.originErrors).toEqual([
      { sourceId: 'comick', sourceName: 'comick', message: 'ComicK down' }
    ])
  })

  it('searches only the requested Source ids', async () => {
    const sources = createSources({
      origins: [
        {
          kind: 'content',
          source: fakeSource({
            id: 'flamecomics',
            search: [hit({ id: 'fc-1', title: 'Pandora Hearts' })]
          })
        },
        {
          kind: 'content',
          source: fakeSource({
            id: 'mangadex',
            search: [hit({ id: 'md-1', title: 'Pandora Hearts' })]
          })
        }
      ]
    })

    const result = await sources.search('Pandora Hearts', { sourceIds: ['flamecomics'] })
    expect(result.groups[0]!.entries.map(e => e.sourceId)).toEqual(['flamecomics'])
    expect(result.batches.map(b => b.sourceId)).toEqual(['flamecomics'])
  })
})

describe('createSources().listing', () => {
  const chapter: SourceChapter = {
    id: 'ch-1',
    title: 'Chapter 1',
    chapterNumber: 1,
    language: 'en',
    pagesCount: 10,
    isUnavailable: false,
    scanlatorId: null,
    volume: null,
    externalUrl: null
  }

  it('returns manga and chapters from a Content Source listing', async () => {
    const sources = createSources({
      origins: [{
        kind: 'content',
        source: fakeSource({
          id: 'flamecomics',
          manga: {
            id: 'tbate',
            title: 'The Beginning After the End',
            description: null,
            status: MangaStatus.Ongoing,
            tags: [],
            author: null,
            artist: null,
            coverUrl: null,
            translations: { titles: { en: 'The Beginning After the End' }, descriptions: {}, altTitles: {}, tags: {} }
          },
          chapters: [chapter]
        })
      }]
    })

    const listing = sources.listing({ sourceId: 'flamecomics', listingId: 'tbate' })
    expect(listing.kind).toBe('content')
    expect((await listing.manga()).id).toBe('tbate')
    expect(await listing.chapters()).toEqual({ data: [chapter], total: 1 })
  })

  it('refuses chapters on a Metadata Source', async () => {
    const sources = createSources({
      origins: [{
        kind: 'metadata',
        source: fakeSource({ id: 'anilist', search: [] })
      }]
    })

    const listing = sources.listing({ sourceId: 'anilist', listingId: '1' })
    expect(listing.kind).toBe('metadata')
    await expect(listing.chapters()).rejects.toMatchObject({ code: 'NOT_CONTENT' })
    await expect(listing.pages('ch-1')).rejects.toMatchObject({ code: 'NOT_CONTENT' })
  })

  it('throws UNKNOWN_SOURCE for an unregistered id', () => {
    const sources = createSources({ origins: [] })
    expect(() => sources.listing({ sourceId: 'nope', listingId: '1' }))
      .toThrow(expect.objectContaining({ code: 'UNKNOWN_SOURCE' }))
  })
})

describe('createSources().pages', () => {
  it('returns page URLs from a Content Source', async () => {
    const sources = createSources({
      origins: [{
        kind: 'content',
        source: fakeSource({
          id: 'flamecomics',
          pages: [{ url: 'https://cdn.example/1.webp' }]
        })
      }]
    })

    expect(await sources.pages('flamecomics', 'ch-1')).toEqual([
      { url: 'https://cdn.example/1.webp' }
    ])
  })

  it('refuses pages on a Metadata Source', async () => {
    const sources = createSources({
      origins: [{
        kind: 'metadata',
        source: fakeSource({ id: 'anilist' })
      }]
    })

    await expect(sources.pages('anilist', 'ch-1')).rejects.toMatchObject({ code: 'NOT_CONTENT' })
  })
})

describe('createSources().fallback', () => {
  it('does not return Metadata Source listings', async () => {
    const sources = createSources({
      origins: [{
        kind: 'metadata',
        source: fakeSource({
          id: 'anilist',
          search: [hit({ id: 'al-1', title: 'Star-Fostered Swordmaster' })]
        })
      }]
    })

    const result = await sources.fallback({
      titles: ['Star-Fostered Swordmaster'],
      descriptions: ['A swordmaster reborn into a noble family.'],
      alreadyLinked: []
    })

    expect(result.high).toEqual([])
    expect(result.mid).toEqual([])
  })

  it('throws INVALID_QUERY when every title is blank', async () => {
    const sources = createSources({ origins: [] })
    await expect(sources.fallback({
      titles: ['  ', ''],
      descriptions: [],
      alreadyLinked: []
    })).rejects.toMatchObject({ code: 'INVALID_QUERY' })
  })

  it('auto-links a matching Content Source listing as High', async () => {
    const sources = createSources({
      origins: [{
        kind: 'content',
        source: fakeSource({
          id: 'comick',
          name: 'ComicK',
          search: [hit({
            id: 'ck-1',
            title: 'Star-Fostered Swordmaster',
            description: 'A swordmaster reborn into a noble family.'
          })]
        })
      }]
    })

    const result = await sources.fallback({
      titles: ['Star-Fostered Swordmaster'],
      descriptions: ['A swordmaster reborn into a noble family.'],
      alreadyLinked: []
    })

    expect(result.high).toHaveLength(1)
    expect(result.high[0]!.payload).toMatchObject({
      sourceId: 'comick',
      sourceMangaId: 'ck-1',
      tier: 'high'
    })
    expect(result.libraryDescription).toBe('A swordmaster reborn into a noble family.')
  })

  it('skips Content Sources already linked on the Manga', async () => {
    const sources = createSources({
      origins: [{
        kind: 'content',
        source: fakeSource({
          id: 'comick',
          search: [hit({
            id: 'ck-1',
            title: 'Star-Fostered Swordmaster',
            description: 'A swordmaster reborn into a noble family.'
          })]
        })
      }]
    })

    const result = await sources.fallback({
      titles: ['Star-Fostered Swordmaster'],
      descriptions: ['A swordmaster reborn into a noble family.'],
      alreadyLinked: ['comick']
    })

    expect(result.high).toEqual([])
    expect(result.mid).toEqual([])
  })

  it('still scans a blocked Content Source such as JapScan', async () => {
    const sources = createSources({
      origins: [{
        kind: 'content',
        source: fakeSource({
          id: 'japscan',
          name: 'JapScan',
          search: [hit({
            id: 'js-1',
            title: 'Star-Fostered Swordmaster',
            description: 'A swordmaster reborn into a noble family.'
          })],
          chaptersFail: true
        })
      }]
    })

    const result = await sources.fallback({
      titles: ['Star-Fostered Swordmaster'],
      descriptions: ['A swordmaster reborn into a noble family.'],
      alreadyLinked: []
    })

    expect(result.high[0]!.payload.sourceId).toBe('japscan')
  })
})

describe('createSources().directory', () => {
  it('exposes kind and default languages without identity-trusted flags', () => {
    const sources = createSources({
      origins: [
        { kind: 'content', defaultLanguages: ['en'], source: fakeSource({ id: 'flamecomics' }) },
        { kind: 'metadata', defaultLanguages: ['en'], source: fakeSource({ id: 'anilist' }) }
      ]
    })

    expect(sources.directory.map(d => ({ id: d.id, kind: d.kind }))).toEqual([
      { id: 'flamecomics', kind: 'content' },
      { id: 'anilist', kind: 'metadata' }
    ])
    expect(sources.directory[0]).not.toHaveProperty('identityTrusted')
    expect(sources.describe('flamecomics').defaultLanguages).toEqual(['en'])
  })

  it('throws UNKNOWN_SOURCE for describe of an unregistered id', () => {
    const sources = createSources({ origins: [] })
    expect(() => sources.describe('nope'))
      .toThrow(expect.objectContaining({ code: 'UNKNOWN_SOURCE' }))
  })

  it('registers JapScan as a Content Source and AniList as the Metadata Source', () => {
    const sources = createSources()
    expect(sources.describe('japscan').kind).toBe('content')
    expect(sources.describe('anilist').kind).toBe('metadata')
  })

  it('exposes per-Source default languages on builtins', () => {
    const sources = createSources()
    expect(sources.describe('mangadex').defaultLanguages).toEqual(['en', 'fr', 'es', 'pt'])
    expect(sources.describe('comick').defaultLanguages).toEqual(['en', 'fr', 'es', 'pt'])
    expect(sources.describe('flamecomics').defaultLanguages).toEqual(['en'])
    expect(sources.describe('mangahere').defaultLanguages).toEqual(['en'])
    expect(sources.describe('asurascans').defaultLanguages).toEqual(['en'])
    expect(sources.describe('olympusxyz').defaultLanguages).toEqual(['es'])
    expect(sources.describe('japscan').defaultLanguages).toEqual(['fr'])
  })
})
