import type {
  HomeResponse,
  HomeSection,
  HomepageSection,
  HomepageSectionItem,
  MangaListItem
} from '@skald-scan/shared'
import {
  DEFAULT_HOMEPAGE_SECTIONS,
  HomepageSectionType,
  MangaStatus
} from '@skald-scan/shared'

import {
  getMangaCreditsRow,
  getMangaTranslation,
  listMangaShelfRows
} from '../queries/manga'
import {
  listHomepageSectionItems,
  listHomepageSections,
  replaceHomepageLayout
} from '../queries/homepage'
import { listDiscoverMangaByIds } from '../queries/taxonomy'
import type { DrizzleD1Database } from '../utils/drizzle'
import type { ParsedHomepageSection } from '../utils/homepage-manifest'
import { buildDiscoverFeed, mapDiscoverRow } from './discover-feed'

export type HomeDiscoverInput = {
  popular: MangaListItem[]
  rising: MangaListItem[]
  byCategory: Array<{
    category: string
    facet: 'genre'
    label: string
    manga: MangaListItem[]
  }>
  resolvedLanguage: string
  generatedAt: number
}

function toListItem(item: { status: string } & Omit<MangaListItem, 'status'>): MangaListItem {
  return {
    ...item,
    status: item.status as MangaStatus
  }
}

export function assembleHomeFeed(input: {
  sections: Array<Pick<HomepageSection, 'id' | 'type' | 'overline' | 'title' | 'enabled' | 'sortOrder'>>
  items: Array<Pick<HomepageSectionItem, 'sectionId' | 'mangaId' | 'sortOrder'>>
  discover: HomeDiscoverInput
  mangaById: Record<string, MangaListItem>
  descriptionsById: Record<string, string | null>
}): HomeResponse {
  const layout = input.sections.length > 0
    ? [...input.sections].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    : DEFAULT_HOMEPAGE_SECTIONS

  const itemsBySection = new Map<string, string[]>()
  const sortedItems = [...input.items].sort((a, b) => a.sortOrder - b.sortOrder)
  for (const item of sortedItems) {
    const ids = itemsBySection.get(item.sectionId) ?? []
    ids.push(item.mangaId)
    itemsBySection.set(item.sectionId, ids)
  }

  const sections: HomeSection[] = []
  for (const section of layout) {
    if (!section.enabled) continue
    const overline = section.overline ?? ''
    const mangaIds = itemsBySection.get(section.id) ?? []
    const type = section.type as HomepageSectionType

    switch (type) {
      case HomepageSectionType.Featured: {
        const pickedId = mangaIds[0]
        const manga = (pickedId ? input.mangaById[pickedId] : undefined) ?? input.discover.popular[0] ?? null
        sections.push({
          type: 'featured',
          id: section.id,
          overline,
          title: section.title,
          manga,
          description: manga ? (input.descriptionsById[manga.id] ?? null) : null
        })
        break
      }
      case HomepageSectionType.ContinueReading:
        sections.push({
          type: 'continue_reading',
          id: section.id,
          overline,
          title: section.title
        })
        break
      case HomepageSectionType.CuratedRail: {
        const manga = mangaIds.flatMap(id => input.mangaById[id] ? [input.mangaById[id]] : [])
        if (manga.length === 0) break
        sections.push({
          type: 'curated_rail',
          id: section.id,
          overline,
          title: section.title,
          manga
        })
        break
      }
      case HomepageSectionType.AlgoPopular:
        if (input.discover.popular.length === 0) break
        sections.push({
          type: 'algo_popular',
          id: section.id,
          overline,
          title: section.title,
          manga: input.discover.popular
        })
        break
      case HomepageSectionType.AlgoRising:
        if (input.discover.rising.length === 0) break
        sections.push({
          type: 'algo_rising',
          id: section.id,
          overline,
          title: section.title,
          manga: input.discover.rising
        })
        break
      case HomepageSectionType.AlgoGenres:
        if (input.discover.byCategory.length === 0) break
        sections.push({
          type: 'algo_genres',
          id: section.id,
          overline,
          title: section.title,
          rails: input.discover.byCategory
        })
        break
      default: {
        const _exhaustive: never = type
        void _exhaustive
        break
      }
    }
  }

  return {
    sections,
    resolvedLanguage: input.discover.resolvedLanguage,
    generatedAt: Date.now()
  }
}

export async function buildHomeFeed(
  db: DrizzleD1Database,
  lang: string
): Promise<HomeResponse> {
  const [discover, sections, items] = await Promise.all([
    buildDiscoverFeed(db, lang),
    listHomepageSections(db),
    listHomepageSectionItems(db)
  ])

  const mangaIds = [...new Set(items.map(item => item.mangaId))]
  const visibleRows = await listDiscoverMangaByIds(db, {
    lang,
    audience: 'reader',
    ids: mangaIds
  })
  const mangaById = Object.fromEntries(visibleRows.map(row => [row.id, toListItem(mapDiscoverRow(row))]))

  const featuredId = items
    .filter(item => item.sectionId === 'featured')
    .sort((a, b) => a.sortOrder - b.sortOrder)[0]?.mangaId
  const resolvedFeaturedId = (featuredId && mangaById[featuredId] ? featuredId : discover.popular[0]?.id) ?? null
  const descriptionsById: Record<string, string | null> = {}
  if (resolvedFeaturedId) {
    const [credits, translation] = await Promise.all([
      getMangaCreditsRow(db, resolvedFeaturedId),
      getMangaTranslation(db, resolvedFeaturedId, lang)
    ])
    descriptionsById[resolvedFeaturedId]
      = translation?.description?.trim() || credits?.description?.trim() || null
  }

  return assembleHomeFeed({
    sections,
    items,
    discover: {
      popular: discover.popular.map(toListItem),
      rising: discover.rising.map(toListItem),
      byCategory: discover.byCategory.map(rail => ({
        ...rail,
        manga: rail.manga.map(toListItem)
      })),
      resolvedLanguage: discover.resolvedLanguage,
      generatedAt: discover.generatedAt
    },
    mangaById,
    descriptionsById
  })
}

export async function buildAdminHomepage(db: DrizzleD1Database) {
  const [sections, items] = await Promise.all([
    listHomepageSections(db),
    listHomepageSectionItems(db)
  ])
  const mangaIds = [...new Set(items.map(item => item.mangaId))]
  const shelf = await listMangaShelfRows(db, mangaIds)
  const mangaById = new Map(shelf.map(row => [row.id, {
    id: row.id,
    title: row.title,
    coverUrl: row.coverUrl
  }]))

  const itemsBySection = new Map<string, string[]>()
  for (const item of [...items].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const ids = itemsBySection.get(item.sectionId) ?? []
    ids.push(item.mangaId)
    itemsBySection.set(item.sectionId, ids)
  }

  return {
    sections: sections.map((section) => {
      const mangaIdsForSection = itemsBySection.get(section.id) ?? []
      return {
        id: section.id,
        type: section.type as HomepageSection['type'],
        overline: section.overline ?? '',
        title: section.title,
        enabled: section.enabled,
        sortOrder: section.sortOrder,
        mangaIds: mangaIdsForSection,
        manga: mangaIdsForSection.flatMap(id => mangaById.get(id) ? [mangaById.get(id)!] : [])
      }
    })
  }
}

export async function saveAdminHomepage(
  db: DrizzleD1Database,
  sections: ParsedHomepageSection[]
) {
  await replaceHomepageLayout(db, sections.map(section => ({
    id: section.id,
    type: section.type,
    overline: section.overline,
    title: section.title,
    enabled: section.enabled,
    sortOrder: section.sortOrder,
    mangaIds: section.mangaIds
  })))
}
