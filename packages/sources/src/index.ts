export { createSources } from './sources'
export { IDENTITY_TRUSTED_SOURCE_IDS } from './builtins'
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
  FetchAssetResult,
  DiscoverFallbackResult,
  FallbackCandidatePayload,
  FallbackNearMiss,
  MangaSearchGroup
} from './sources'
export type { CircuitBreakerStatus } from './circuit-breaker'
export type { SourceKind } from './registry'
export type { EnrichedSearchResult } from './import-search'
export type { MangaSource } from './interface'
export { assetHeaders } from './asset-headers'
export type { AssetHeadersOptions } from './asset-headers'
export {
  DEFAULT_SOCKS_PROXY_HOSTS,
  WEEBCENTRAL_PAGE_CDN_HOSTS,
  hostnameUsesSocksProxy,
  resolveSocksProxyHosts
} from './socks-hosts'
export {
  createIngestSourceHopFetch,
  INGEST_SOURCE_PROXY_HEADER,
  INGEST_SOURCE_PROXY_PATH,
  resolveIngestSourceHopFetch
} from './socks-hop'
export type { IngestSourceHopOptions, IngestSourceProxyRequest } from './socks-hop'
export { SourceError } from './types'
export type {
  SourceErrorCode,
  SourceSearchOptions,
  LocaleTitles,
  SourceSearchResult,
  SourceManga,
  SourceMangaTranslations,
  SourcePopularity,
  SourcePopularitySignal,
  SourceChapter,
  SourceChapterOptions,
  SourceChapterPage
} from './types'
