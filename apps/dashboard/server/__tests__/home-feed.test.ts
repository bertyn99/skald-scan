import { describe, expect, it } from 'vitest'

import type { MangaListItem } from '@skald-scan/shared'
import { DEFAULT_HOMEPAGE_SECTIONS } from '@skald-scan/shared'

import { assembleHomeFeed, type HomeDiscoverInput } from '../services/home-feed'
import { parseHomepagePutBody } from '../utils/homepage-manifest'

function mangaItem(id: string, title: string): MangaListItem {
  return {
    id,
    title,
    coverUrl: `/${id}.jpg`,
    status: 'ongoing',
    chapterCount: 10,
    updatedAt: 1
  }
}

function discover(overrides: Partial<HomeDiscoverInput> = {}): HomeDiscoverInput {
  return {
    popular: [mangaItem('pop-1', 'Popular One'), mangaItem('pop-2', 'Popular Two')],
    rising: [mangaItem('rise-1', 'Rising One')],
    byCategory: [{
      category: 'action',
      facet: 'genre',
      label: 'Action',
      manga: [mangaItem('act-1', 'Action One')]
    }],
    resolvedLanguage: 'en',
    generatedAt: 99,
    ...overrides
  }
}

describe('assembleHomeFeed', () => {
  it('falls back to the default layout and uses popular[0] as featured', () => {
    const home = assembleHomeFeed({
      sections: [],
      items: [],
      discover: discover(),
      mangaById: {},
      descriptionsById: {}
    })

    expect(home.sections.find(s => s.type === 'featured')?.type).toBe('featured')
    const featured = home.sections.find(s => s.type === 'featured')
    if (featured?.type === 'featured') {
      expect(featured.manga?.id).toBe('pop-1')
    }
    expect(home.sections.some(s => s.id === 'staff_picks')).toBe(false)
  })

  it('uses a curated featured title when that manga is visible', () => {
    const picked = mangaItem('hero-1', 'Editorial Hero')
    const home = assembleHomeFeed({
      sections: DEFAULT_HOMEPAGE_SECTIONS,
      items: [{ sectionId: 'featured', mangaId: 'hero-1', sortOrder: 0 }],
      discover: discover(),
      mangaById: { 'hero-1': picked },
      descriptionsById: { 'hero-1': 'A hand-picked synopsis.' }
    })

    const featured = home.sections.find(s => s.type === 'featured')
    expect(featured?.type).toBe('featured')
    if (featured?.type === 'featured') {
      expect(featured.manga?.id).toBe('hero-1')
      expect(featured.description).toBe('A hand-picked synopsis.')
    }
  })

  it('falls back to popular[0] when the curated featured title is not visible', () => {
    const home = assembleHomeFeed({
      sections: DEFAULT_HOMEPAGE_SECTIONS,
      items: [{ sectionId: 'featured', mangaId: 'missing', sortOrder: 0 }],
      discover: discover(),
      mangaById: {},
      descriptionsById: {}
    })

    const featured = home.sections.find(s => s.type === 'featured')
    if (featured?.type === 'featured') {
      expect(featured.manga?.id).toBe('pop-1')
    }
  })

  it('omits an empty staff-picks rail and preserves curated order', () => {
    const empty = assembleHomeFeed({
      sections: DEFAULT_HOMEPAGE_SECTIONS,
      items: [],
      discover: discover(),
      mangaById: {},
      descriptionsById: {}
    })
    expect(empty.sections.some(s => s.id === 'staff_picks')).toBe(false)

    const a = mangaItem('a', 'A')
    const b = mangaItem('b', 'B')
    const filled = assembleHomeFeed({
      sections: DEFAULT_HOMEPAGE_SECTIONS,
      items: [
        { sectionId: 'staff_picks', mangaId: 'b', sortOrder: 0 },
        { sectionId: 'staff_picks', mangaId: 'a', sortOrder: 1 },
        { sectionId: 'staff_picks', mangaId: 'gone', sortOrder: 2 }
      ],
      discover: discover(),
      mangaById: { a, b },
      descriptionsById: {}
    })
    const rail = filled.sections.find(s => s.id === 'staff_picks')
    expect(rail?.type).toBe('curated_rail')
    if (rail?.type === 'curated_rail') {
      expect(rail.manga.map(m => m.id)).toEqual(['b', 'a'])
    }
  })

  it('omits disabled sections and keeps continue-reading as a marker', () => {
    const home = assembleHomeFeed({
      sections: DEFAULT_HOMEPAGE_SECTIONS.map(section =>
        section.id === 'rising' ? { ...section, enabled: false } : section
      ),
      items: [],
      discover: discover(),
      mangaById: {},
      descriptionsById: {}
    })

    expect(home.sections.some(s => s.id === 'rising')).toBe(false)
    expect(home.sections.some(s => s.type === 'continue_reading')).toBe(true)
    expect(home.sections.find(s => s.type === 'algo_popular')?.type).toBe('algo_popular')
  })
})

describe('parseHomepagePutBody', () => {
  it('accepts the default six sections with a featured pick and staff picks', () => {
    const parsed = parseHomepagePutBody({
      sections: DEFAULT_HOMEPAGE_SECTIONS.map((section, index) => ({
        ...section,
        sortOrder: index,
        mangaIds: section.id === 'featured'
          ? ['hero-1']
          : section.id === 'staff_picks'
            ? ['a', 'b']
            : []
      }))
    })

    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.sections.find(s => s.id === 'featured')?.mangaIds).toEqual(['hero-1'])
      expect(parsed.sections.find(s => s.id === 'staff_picks')?.mangaIds).toEqual(['a', 'b'])
    }
  })

  it('rejects a featured section with more than one manga', () => {
    const parsed = parseHomepagePutBody({
      sections: DEFAULT_HOMEPAGE_SECTIONS.map(section => ({
        ...section,
        mangaIds: section.id === 'featured' ? ['a', 'b'] : []
      }))
    })
    expect(parsed.ok).toBe(false)
  })

  it('rejects a payload that is missing a required section', () => {
    const parsed = parseHomepagePutBody({
      sections: DEFAULT_HOMEPAGE_SECTIONS.slice(1)
    })
    expect(parsed.ok).toBe(false)
  })
})
