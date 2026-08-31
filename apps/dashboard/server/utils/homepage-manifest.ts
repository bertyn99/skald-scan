import {
  DEFAULT_HOMEPAGE_SECTIONS,
  HOMEPAGE_CURATED_RAIL_MAX,
  HOMEPAGE_FEATURED_MAX,
  HomepageSectionType,
  type HomepageAdminPutRequest,
  type HomepageSectionDefinition
} from '@skald-scan/shared'

export type ParsedHomepageSection = HomepageSectionDefinition & {
  mangaIds: string[]
}

export type HomepagePutParseResult =
  | { ok: true, sections: ParsedHomepageSection[] }
  | { ok: false, error: string }

const REQUIRED_IDS = new Set(DEFAULT_HOMEPAGE_SECTIONS.map(section => section.id))
const TYPE_BY_ID = new Map(DEFAULT_HOMEPAGE_SECTIONS.map(section => [section.id, section.type]))

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const ids: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.trim().length === 0) return null
    ids.push(entry.trim())
  }
  if (new Set(ids).size !== ids.length) return null
  return ids
}

export function parseHomepagePutBody(body: unknown): HomepagePutParseResult {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Body must be an object' }
  }

  const sectionsValue = (body as HomepageAdminPutRequest).sections
  if (!Array.isArray(sectionsValue) || sectionsValue.length !== DEFAULT_HOMEPAGE_SECTIONS.length) {
    return { ok: false, error: `Exactly ${DEFAULT_HOMEPAGE_SECTIONS.length} sections are required` }
  }

  const seenIds = new Set<string>()
  const seenOrders = new Set<number>()
  const sections: ParsedHomepageSection[] = []

  for (const raw of sectionsValue) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Each section must be an object' }
    }

    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!REQUIRED_IDS.has(id) || seenIds.has(id)) {
      return { ok: false, error: 'Sections must include each default id exactly once' }
    }
    seenIds.add(id)

    const expectedType = TYPE_BY_ID.get(id)
    if (raw.type !== expectedType) {
      return { ok: false, error: `Section ${id} must have type ${expectedType}` }
    }

    const title = typeof raw.title === 'string' ? raw.title.trim() : ''
    if (!title) {
      return { ok: false, error: `Section ${id} needs a title` }
    }

    const overline = typeof raw.overline === 'string' ? raw.overline.trim() : ''
    if (typeof raw.enabled !== 'boolean' || typeof raw.sortOrder !== 'number' || !Number.isInteger(raw.sortOrder)) {
      return { ok: false, error: `Section ${id} has invalid enabled/sortOrder` }
    }
    if (seenOrders.has(raw.sortOrder)) {
      return { ok: false, error: 'sortOrder values must be unique' }
    }
    seenOrders.add(raw.sortOrder)

    const mangaIds = asStringArray(raw.mangaIds ?? [])
    if (!mangaIds) {
      return { ok: false, error: `Section ${id} has invalid mangaIds` }
    }

    if (id === 'featured' && mangaIds.length > HOMEPAGE_FEATURED_MAX) {
      return { ok: false, error: 'Featured can pick at most one manga' }
    }
    if (id === 'staff_picks' && mangaIds.length > HOMEPAGE_CURATED_RAIL_MAX) {
      return { ok: false, error: `Staff Picks can list at most ${HOMEPAGE_CURATED_RAIL_MAX} titles` }
    }
    if (
      (
        raw.type === HomepageSectionType.AlgoPopular
        || raw.type === HomepageSectionType.AlgoRising
        || raw.type === HomepageSectionType.AlgoGenres
        || raw.type === HomepageSectionType.ContinueReading
      )
      && mangaIds.length > 0
    ) {
      return { ok: false, error: `Section ${id} cannot have mangaIds` }
    }

    sections.push({
      id,
      type: raw.type,
      overline,
      title,
      enabled: raw.enabled,
      sortOrder: raw.sortOrder,
      mangaIds
    })
  }

  return { ok: true, sections }
}
