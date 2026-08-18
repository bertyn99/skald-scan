// Source-agnostic normalized entity types.
//
// These shapes are what services consume after a `MangaSource` adapter has
// translated the upstream provider's response (MangaDex, AniList, future
// sources). The goal is one stable contract: services stop importing
// provider-specific types and read from these interfaces instead.

import type { MangaStatus } from './constants'

export type SourceErrorCode =
  | 'NOT_FOUND'
  | 'UPSTREAM_ERROR'
  | 'RATE_LIMITED'
  | 'PARSE_ERROR'
  | 'NOT_CONTENT'
  | 'UNKNOWN_SOURCE'
  | 'TIMEOUT'
  | 'INVALID_QUERY'

// Typed error thrown by source adapters. The `code` lets services route
// failures (e.g. NOT_FOUND → 404 to the client) without inspecting messages.
export class SourceError extends Error {
  constructor(
    message: string,
    readonly code: SourceErrorCode,
    override readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'SourceError'
  }
}

// Search
export interface SourceSearchOptions {
  limit?: number
  offset?: number
  contentRating?: string[]
}

/** Per-locale title map shared by search results and manga detail translations. */
export type LocaleTitles = Record<string, string>

export interface SourceSearchResult {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  status: MangaStatus | null
  tags: string[]
  /** Chapter count when the provider exposes it at search time (may be approximate). */
  chapterCount?: number | null
  /**
   * Per-locale titles when known without a detail fetch.
   * Same shape as `SourceMangaTranslations.titles` — use `pickOriginalTitle()`
   * downstream to derive original title/lang and match keys.
   */
  localeTitles?: LocaleTitles
  /** Primary author/creator when known at search time. */
  author?: string | null
  /** Original publication / debut year when known at search time. */
  startYear?: number | null
}

// Manga detail
export interface SourceManga {
  id: string
  title: string
  description: string | null
  status: MangaStatus
  tags: string[]
  author: string | null
  artist: string | null
  coverUrl: string | null
  /** Original publication / debut year when known. */
  startYear?: number | null
  translations: SourceMangaTranslations
  originFormat?: 'manga' | 'manhwa' | 'manhua' | null
  isWebtoon?: boolean | null
  contentRating?: 'safe' | 'suggestive' | 'erotica' | 'pornographic' | 'mature' | null
  structuredTags?: Array<{ name: string, group?: string }>
  popularity?: SourcePopularity
}

export type SourcePopularitySignal = {
  kind: 'follows' | 'favourites' | 'likes' | 'views' | 'bookmarks' | 'rating'
  value: number
  unit?: string
}

export type SourcePopularity = {
  signals: SourcePopularitySignal[]
  tier?: 'top10' | 'top100' | 'top500'
}

// Per-language metadata for the translations table + FTS.
// Keys are BCP-47-ish language codes. altTitles is grouped per language
// so downstream can flatten to a JSON string array for FTS tokenization.
export interface SourceMangaTranslations {
  titles: LocaleTitles
  descriptions: Record<string, string>
  altTitles: Record<string, string[]>
  tags: Record<string, string[]>
}

// Chapters
export interface SourceChapterOptions {
  language?: string | string[]
  includeUnavailable?: boolean
}

export interface SourceChapter {
  id: string
  title: string | null
  chapterNumber: number
  language: string
  pagesCount: number
  isUnavailable: boolean
  scanlatorId: string | null
  volume: string | null
  externalUrl: string | null
}

// Pages
export interface SourceChapterPage {
  url: string
  dataSaverUrl?: string
}
