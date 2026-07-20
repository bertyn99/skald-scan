import type { MangaStatus } from '@skald-scan/shared'

// Mirrors SourceSearchResult from @skald-scan/sources (server-side type, not browser-compatible).
export interface SourceSearchResult {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  status: MangaStatus | null
  tags: string[]
  chapterCount?: number | null
  localeTitles?: Record<string, string>
  author?: string | null
  startYear?: number | null
}

export interface EnrichedSearchResult extends SourceSearchResult {
  sourceId: string
  sourceName: string
  originalTitle: string | null
  originalLang: string | null
  availableLocales: string[]
  matchKey: string | null
  metadataMatchKey: string | null
  chapterCount: number | null
  author: string | null
  startYear: number | null
}

export interface MangaSearchGroup {
  matchKey: string | null
  metadataMatchKey: string | null
  originalTitle: string | null
  originalLang: string | null
  author: string | null
  startYear: number | null
  entries: EnrichedSearchResult[]
}

export interface SourceSearchResponse {
  batches: SourceSearchBatch[]
  groups: MangaSearchGroup[]
}

export interface SourceSearchBatch {
  sourceId: string
  sourceName: string
  durationMs: number
  results: SourceSearchResult[]
  error?: string
}

// API response shape from /api/sources/import. Manga is added to the library immediately;
// background jobs enrich metadata and download chapters.
export interface SourceImportResponse {
  jobId: string
  mangaId: string
  asyncImport: true
}

export interface ImportStatus {
  title: string
  message: string
  error: boolean
  progress?: boolean
  libraryLink?: string
}
