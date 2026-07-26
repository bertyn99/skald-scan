import { CategoryFacet, ContentRating } from '../constants'

export type CanonicalCategory = {
  slug: string
  facet: CategoryFacet
  label: string
}

/** Canonical genre slugs (~16). */
export const CANONICAL_GENRES: CanonicalCategory[] = [
  { slug: 'action', facet: CategoryFacet.Genre, label: 'Action' },
  { slug: 'adventure', facet: CategoryFacet.Genre, label: 'Adventure' },
  { slug: 'comedy', facet: CategoryFacet.Genre, label: 'Comedy' },
  { slug: 'drama', facet: CategoryFacet.Genre, label: 'Drama' },
  { slug: 'fantasy', facet: CategoryFacet.Genre, label: 'Fantasy' },
  { slug: 'horror', facet: CategoryFacet.Genre, label: 'Horror' },
  { slug: 'isekai', facet: CategoryFacet.Genre, label: 'Isekai' },
  { slug: 'martial-arts', facet: CategoryFacet.Genre, label: 'Martial Arts' },
  { slug: 'mystery', facet: CategoryFacet.Genre, label: 'Mystery' },
  { slug: 'psychological', facet: CategoryFacet.Genre, label: 'Psychological' },
  { slug: 'romance', facet: CategoryFacet.Genre, label: 'Romance' },
  { slug: 'school', facet: CategoryFacet.Genre, label: 'School' },
  { slug: 'sci-fi', facet: CategoryFacet.Genre, label: 'Sci-Fi' },
  { slug: 'slice-of-life', facet: CategoryFacet.Genre, label: 'Slice of Life' },
  { slug: 'sports', facet: CategoryFacet.Genre, label: 'Sports' },
  { slug: 'supernatural', facet: CategoryFacet.Genre, label: 'Supernatural' }
]

export const CANONICAL_DEMOGRAPHICS: CanonicalCategory[] = [
  { slug: 'shounen', facet: CategoryFacet.Demographic, label: 'Shounen' },
  { slug: 'shoujo', facet: CategoryFacet.Demographic, label: 'Shoujo' },
  { slug: 'seinen', facet: CategoryFacet.Demographic, label: 'Seinen' },
  { slug: 'josei', facet: CategoryFacet.Demographic, label: 'Josei' }
]

export const CANONICAL_CONTENT: CanonicalCategory[] = [
  { slug: 'gore', facet: CategoryFacet.Content, label: 'Gore' },
  { slug: 'violence', facet: CategoryFacet.Content, label: 'Violence' },
  { slug: 'sexual-themes', facet: CategoryFacet.Content, label: 'Sexual Themes' }
]

export const ALL_CANONICAL_CATEGORIES = [
  ...CANONICAL_GENRES,
  ...CANONICAL_DEMOGRAPHICS,
  ...CANONICAL_CONTENT
]

const ALIAS_MAP: Record<string, { facet: CategoryFacet, slug: string }> = {}

function registerAliases(slug: string, facet: CategoryFacet, aliases: string[]) {
  for (const alias of aliases) {
    ALIAS_MAP[normalizeTag(alias)] = { facet, slug }
  }
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/[_\s]+/g, '-')
}

for (const cat of CANONICAL_GENRES) {
  registerAliases(cat.slug, CategoryFacet.Genre, [cat.slug, cat.label])
}
registerAliases('sci-fi', CategoryFacet.Genre, ['science fiction', 'sci fi', 'scifi'])
registerAliases('slice-of-life', CategoryFacet.Genre, ['slice of life', 'sol'])
registerAliases('martial-arts', CategoryFacet.Genre, ['martial arts', 'martial-arts'])
registerAliases('supernatural', CategoryFacet.Genre, ['super natural'])
registerAliases('psychological', CategoryFacet.Genre, ['psychological thriller'])
registerAliases('isekai', CategoryFacet.Genre, ['isekai', 'another world'])

for (const cat of CANONICAL_DEMOGRAPHICS) {
  registerAliases(cat.slug, CategoryFacet.Demographic, [cat.slug, cat.label])
}

for (const cat of CANONICAL_CONTENT) {
  registerAliases(cat.slug, CategoryFacet.Content, [cat.slug, cat.label])
}
registerAliases('gore', CategoryFacet.Content, ['graphic violence', 'bloody'])
registerAliases('violence', CategoryFacet.Content, ['violent'])
registerAliases('sexual-themes', CategoryFacet.Content, ['sexual content', 'ecchi', 'fanservice'])

const CONTENT_RATING_ALIASES: Record<string, ContentRating> = {
  'adult': ContentRating.Adult,
  'hentai': ContentRating.Adult,
  'pornographic': ContentRating.Adult,
  'mature': ContentRating.Mature,
  'erotica': ContentRating.Mature,
  'suggestive': ContentRating.Suggestive,
  'ecchi': ContentRating.Suggestive
}

export type MappedCategory = { facet: CategoryFacet, category: string }

export function mapTagToCategory(tag: string): MappedCategory | null {
  const normalized = normalizeTag(tag)
  const mapped = ALIAS_MAP[normalized]
  if (!mapped) return null
  return { facet: mapped.facet, category: mapped.slug }
}

export function mapTagsToCategories(tags: string[]): MappedCategory[] {
  const seen = new Set<string>()
  const result: MappedCategory[] = []
  for (const tag of tags) {
    const mapped = mapTagToCategory(tag)
    if (!mapped) continue
    const key = `${mapped.facet}:${mapped.category}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(mapped)
  }
  return result
}

export function inferContentRatingFromTags(tags: string[]): ContentRating {
  let rating = ContentRating.General
  for (const tag of tags) {
    const normalized = normalizeTag(tag)
    const inferred = CONTENT_RATING_ALIASES[normalized]
    if (inferred) {
      const order = [ContentRating.General, ContentRating.Suggestive, ContentRating.Mature, ContentRating.Adult]
      if (order.indexOf(inferred) > order.indexOf(rating)) {
        rating = inferred
      }
    }
  }
  return rating
}

export function parseTagsJson(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((t): t is string => typeof t === 'string')
  } catch {
    return []
  }
}

export function getCategoryLabel(slug: string, facet: CategoryFacet): string {
  const found = ALL_CANONICAL_CATEGORIES.find(c => c.slug === slug && c.facet === facet)
  return found?.label ?? slug
}
