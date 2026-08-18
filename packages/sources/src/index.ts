export { createSources } from './sources'
export type {
  Sources,
  SourcesConfig,
  SourceDescriptor,
  SourceListingRef,
  OriginSearchBatch,
  OriginError,
  ImportSearchResult,
  ListingHandle,
  FallbackInput,
  OriginRegistration,
  FetchAssetResult
} from './sources'
export type { SourceKind } from './registry'
export type { MangaSearchGroup, EnrichedSearchResult } from './import-search'
export { assetHeaders } from './asset-headers'

export * from './types'
export * from './interface'
export * from './constants'
export * from './registry'
export * from './orchestrator'
export * from './builtins'
export * from './html'
export * from './http'
export * from './utils/search'
export * from './match-score'
export * from './fallback-discovery'
export * from './identity'

// ── Origins (internal Adapters; prefer createSources() from dashboard) ──
export { MangaDexSource, mapMangaDexStatus } from './providers/mangadex/index'
export {
  MangaDexClient,
  MangaDexClientError,
  buildMangaDexCoverUrl,
  DEFAULT_MANGADEX_BASE_URL,
  DEFAULT_MANGADEX_UPLOADS_BASE_URL,
  DEFAULT_MANGADEX_USER_AGENT
} from './providers/mangadex/client'
export type {
  MangaDexClientOptions,
  MangaSearchOptions,
  MangaChapterOptions,
  MangaDexCoverSize
} from './providers/mangadex/client'
export type {
  MangaDexManga,
  MangaDexSearchResponse,
  MangaDexEntityResponse,
  MangaDexChapter,
  MangaDexPage,
  MangaDexCoverArt,
  MangaDexCoverArtWithUrl,
  MangaDexAuthor,
  MangaDexLocalizedString
} from './providers/mangadex/types'
export { AniListSource } from './providers/anilist/index'
export { ComickSource } from './providers/comick/index'
export { MangaHereSource } from './providers/mangahere/index'
export { MangaPillSource } from './providers/mangapill/index'
export { MangaReaderSource } from './providers/mangareader/index'
export { AsuraScansSource } from './providers/asurascans/index'
export { WeebCentralSource } from './providers/weebcentral/index'
export { MangaKakalotSource } from './providers/mangakakalot/index'
export { ComixSource } from './providers/comix/index'
export { OlympusXYZSource } from './providers/olympusxyz/index'
export { JapScanSource } from './providers/japscan/index'
export { FlameComicsSource } from './providers/flamecomics/index'

