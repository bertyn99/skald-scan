export enum MangaStatus {
  Ongoing = 'ongoing',
  Completed = 'completed',
  Hiatus = 'hiatus',
  Cancelled = 'cancelled',
}

export enum SyncStatus {
  Idle = 'idle',
  Syncing = 'syncing',
  Error = 'error',
}

/** Terminal / in-flight states for `processed_jobs` (queue Job status). */
export enum ProcessedJobStatus {
  Processing = 'processing',
  Completed = 'completed',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

export enum UserRole {
  Admin = 'admin',
  Reader = 'reader',
}

export enum ChapterStatus {
  Available = 'available',
  Unavailable = 'unavailable',
  Pending = 'pending',
  Processing = 'processing',
}

/** Pages not stored yet — waiting for a Download wave or already in flight. */
export function isChapterAwaitingPages(status: string | null | undefined): boolean {
  return status === ChapterStatus.Pending || status === ChapterStatus.Processing
}

export enum Language {
  En = 'en',
  Ja = 'ja',
  Ko = 'ko',
  Zh = 'zh',
  Fr = 'fr',
  Es = 'es',
  EsLa = 'es-la',
  Pt = 'pt',
  PtBr = 'pt-br',
}

// Languages mirrored by default when none are configured per-manga.
// Used by sync-chapters when `manga_sources.languages` is NULL.
export const DEFAULT_LANGUAGES: string[] = [Language.En, Language.Fr, Language.Es, Language.Pt]

/**
 * First import: English, unless the source only publishes one locale
 * (JapScan → fr, Olympus → es). Extra languages are added later on the title.
 */
export function firstImportLanguages(sourceDefaultLanguages: readonly string[]): string[] {
  if (sourceDefaultLanguages.length === 1) {
    const only = sourceDefaultLanguages[0]
    if (only && isLanguageCode(only)) return [only]
  }
  return [Language.En]
}

export function isLanguageCode(value: unknown): value is string {
  return typeof value === 'string' && (Object.values(Language) as string[]).includes(value)
}

export function parseLanguageList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return DEFAULT_LANGUAGES
  const filtered = raw.filter(isLanguageCode)
  return filtered.length > 0 ? filtered : DEFAULT_LANGUAGES
}

// Parse an Accept-Language header (RFC 7231 §5.3.5) into the best-supported
// Language code. Honors q= weights (descending), then falls back to tag-prefix
// matching (e.g. `es-MX` → `es`, `pt-PT` → `pt`). Returns null when nothing
// matches so callers can apply their own final fallback.
//
// Tag variants: `zh-Hant`/`zh-TW` map to `zh` (we don't distinguish Traditional
// vs Simplified in this catalog); `pt-BR` matches the dedicated `pt-br` code
// exactly before falling back to `pt`; same for `es-419` → `es-la` → `es`.
const LANGUAGE_VALUES = Object.values(Language) as string[]

export function parseAcceptLanguage(header?: string | null): string | null {
  if (!header) return null

  const parsed = header
    .split(',')
    .map(part => {
      const [tag, ...params] = part.trim().split(';')
      const qParam = params.find(p => p.trim().startsWith('q='))
      const q = qParam ? Number.parseFloat(qParam.slice(2)) : 1
      return { tag: (tag ?? '').toLowerCase(), q: Number.isFinite(q) ? q : 0 }
    })
    .filter(entry => entry.tag.length > 0 && entry.q > 0)
    .sort((a, b) => b.q - a.q)

  for (const { tag } of parsed) {
    // Exact (e.g. "pt-br", "es-la").
    if (LANGUAGE_VALUES.includes(tag)) return tag as Language
    // Region-stripped (e.g. "es-mx" → "es", "fr-ca" → "fr").
    const base = tag.split('-')[0]!
    if (LANGUAGE_VALUES.includes(base)) return base as Language
    // Locale-to-dialect mapping (e.g. "pt-br" base is "pt" — already matched
    // above — but a header like "pt-br,es-419" needs the second to hit es-la).
    const DIALECT_BY_BASE: Record<string, string> = { es: Language.EsLa, pt: Language.PtBr }
    const dialect = DIALECT_BY_BASE[base]
    if (dialect && LANGUAGE_VALUES.includes(dialect)) return dialect as Language
  }

  return null
}

export enum SourceId {
  MangaDex = 'mangadex',
  AsuraScans = 'asurascans',
  WeebCentral = 'weebcentral',
  FlameComics = 'flamecomics',
  OlympusXyz = 'olympusxyz',
  MangaHere = 'mangahere',
  MangaPill = 'mangapill',
  MangaKakalot = 'mangakakalot',
  MangaReader = 'mangareader',
  ComicK = 'comick',
  Comix = 'comix',
  AniList = 'anilist',
  JapScan = 'japscan'
}

export enum ReadingMode {
  RtlPaged = 'rtl-paged',
  LtrPaged = 'ltr-paged',
  ContinuousVertical = 'continuous-vertical',
  PagedWebtoon = 'paged-webtoon'
}

export enum ImageQuality {
  Low = 'low',
  Standard = 'standard',
  High = 'high'
}

export enum ContentRating {
  General = 'general',
  Suggestive = 'suggestive',
  Mature = 'mature',
  Adult = 'adult'
}

export enum OriginFormat {
  Manga = 'manga',
  Manhwa = 'manhwa',
  Manhua = 'manhua'
}

export enum CategoryFacet {
  Genre = 'genre',
  Demographic = 'demographic',
  Content = 'content'
}

export enum CollectionKind {
  Library = 'library',
  Custom = 'custom'
}

/** Member ticket asking Admin to Import a work that is not yet a Manga. */
export enum CatalogProposalStatus {
  Pending = 'pending',
  Accepted = 'accepted',
  Linked = 'linked',
  Declined = 'declined'
}

/** Member ticket about a problem on an existing Manga / Chapter. */
export enum CatalogReportStatus {
  Pending = 'pending',
  Resolved = 'resolved',
  Declined = 'declined'
}

export enum CatalogReportKind {
  UnreadableChapter = 'unreadable-chapter',
  MissingChapters = 'missing-chapters',
  BadMetadata = 'bad-metadata',
  Other = 'other'
}

/** Member ticket about the reader app itself (layout, broken control, etc.). */
export enum AppReportStatus {
  Pending = 'pending',
  Resolved = 'resolved',
  Declined = 'declined'
}

export enum AppReportKind {
  Layout = 'layout',
  BrokenControl = 'broken-control',
  Performance = 'performance',
  Other = 'other'
}

/** Minimum likes+library saves for Popular / sort=popular confidence gate. */
export const POPULAR_CONFIDENCE_MIN = 3

/** Fixed genre rail order for discover (first 6 with ≥8 inventory). */
export const DISCOVER_GENRE_RAIL_ORDER = [
  'action',
  'romance',
  'fantasy',
  'comedy',
  'drama',
  'adventure',
  'slice-of-life',
  'mystery',
  'horror',
  'sci-fi',
  'sports',
  'supernatural',
  'psychological',
  'isekai',
  'school',
  'martial-arts'
] as const

/** Per-user collection auto-created for Library (starred) manga in the reader. */
export const LIBRARY_COLLECTION_NAME = 'Library' as const

export const HomepageSectionType = {
  Featured: 'featured',
  ContinueReading: 'continue_reading',
  CuratedRail: 'curated_rail',
  AlgoPopular: 'algo_popular',
  AlgoRising: 'algo_rising',
  AlgoGenres: 'algo_genres'
} as const

export type HomepageSectionType = (typeof HomepageSectionType)[keyof typeof HomepageSectionType]

export type HomepageSectionDefinition = {
  id: string
  type: HomepageSectionType
  overline: string
  title: string
  enabled: boolean
  sortOrder: number
}

export const DEFAULT_HOMEPAGE_SECTIONS: readonly HomepageSectionDefinition[] = [
  { id: 'featured', type: HomepageSectionType.Featured, overline: 'Featured', title: 'Start here', enabled: true, sortOrder: 0 },
  { id: 'continue_reading', type: HomepageSectionType.ContinueReading, overline: 'Resume', title: 'Continue Reading', enabled: true, sortOrder: 1 },
  { id: 'staff_picks', type: HomepageSectionType.CuratedRail, overline: 'Editorial', title: 'Staff Picks', enabled: true, sortOrder: 2 },
  { id: 'popular', type: HomepageSectionType.AlgoPopular, overline: 'Trending', title: 'Popular This Week', enabled: true, sortOrder: 3 },
  { id: 'rising', type: HomepageSectionType.AlgoRising, overline: 'Rising', title: 'On the Rise', enabled: true, sortOrder: 4 },
  { id: 'genres', type: HomepageSectionType.AlgoGenres, overline: 'Browse', title: 'Genres', enabled: true, sortOrder: 5 }
]

export const HOMEPAGE_FEATURED_MAX = 1
export const HOMEPAGE_CURATED_RAIL_MAX = 24
