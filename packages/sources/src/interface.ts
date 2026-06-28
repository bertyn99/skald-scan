import type {
  SourceChapter,
  SourceChapterOptions,
  SourceChapterPage,
  SourceManga,
  SourceSearchOptions,
  SourceSearchResult,
} from './types'

// The contract every manga source adapter must satisfy.
//
// Implementations wrap a provider-specific client (e.g. MangaDexClient) and
// own ALL extraction/mapping logic. Services consume this interface so they
// stop caring about which provider the data came from.
//
// Provider capability notes:
// - Metadata-only providers (e.g. AniList) MAY throw SourceError{code:'NOT_FOUND'}
//   from getMangaChapters / getChapterPages. Orchestrators must treat that as a
//   "not supported, try next source" signal rather than a hard failure.
export interface MangaSource {
  readonly id: string
  readonly name: string
  searchManga(
    query: string,
    options?: SourceSearchOptions,
  ): Promise<{ data: SourceSearchResult[]; total: number }>
  getManga(mangaId: string): Promise<SourceManga>
  getMangaChapters(
    mangaId: string,
    options?: SourceChapterOptions,
  ): Promise<{ data: SourceChapter[]; total: number }>
  getChapterPages(chapterId: string): Promise<SourceChapterPage[]>
}
