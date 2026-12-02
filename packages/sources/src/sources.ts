import { assetHeaders } from './asset-headers'
import { BUILTIN_SOURCES, IDENTITY_TRUSTED_SOURCE_IDS } from './builtins'
import { CircuitBreaker, type CircuitBreakerStatus } from './circuit-breaker'
import {
  discoverFallbackCandidates,
  expandSearchQueries,
  getMangaFromSource,
  type DiscoverFallbackResult,
  type FallbackCandidatePayload,
  type FallbackNearMiss
} from './fallback-discovery'
import {
  assertStatus,
  DEFAULT_FETCH_ASSET_MAX_BYTES,
  HttpClient,
  readArrayBufferWithLimit
} from './http'
import {
  enrichSearchBatch,
  groupSearchResults,
  pickableGroups,
  propagateMetadata,
  type MangaSearchGroup
} from './import-search'
import type { MangaSource } from './interface'
import { buildLocalInventory, type LocalInventory } from './match-score'
import { createDefaultRegistry, MangaSourceRegistry, type SourceKind } from './registry'
import { SourceError } from './types'
import type {
  SourceChapter,
  SourceChapterOptions,
  SourceChapterPage,
  SourceManga,
  SourceSearchResult
} from './types'

const DEFAULT_SEARCH_TIMEOUT_MS = 8_000
const DEFAULT_ENRICH_BUDGET_MS = 12_000

export type SourceListingRef = { sourceId: string, listingId: string }

export type SourceDescriptor = {
  id: string
  name: string
  kind: SourceKind
  defaultLanguages: readonly string[]
}

export type OriginSearchBatch = {
  sourceId: string
  sourceName: string
  durationMs: number
  results: SourceSearchResult[]
  error?: string
}

export type OriginError = {
  sourceId: string
  sourceName: string
  message: string
}

export type ImportSearchResult = {
  groups: MangaSearchGroup[]
  batches: OriginSearchBatch[]
  originErrors: OriginError[]
}

export type ListingHandle = {
  ref: SourceListingRef
  kind: SourceKind
  manga(): Promise<SourceManga>
  chapters(opts?: SourceChapterOptions): Promise<{ data: SourceChapter[], total: number }>
  pages(chapterId: string): Promise<SourceChapterPage[]>
}

export type FallbackInput = {
  titles: string[]
  descriptions: string[]
  canonicalMatchKey?: string | null
  canonicalOriginalTitle?: string | null
  alreadyLinked: Iterable<string>
}

export type OriginRegistration = {
  source: MangaSource
  kind: SourceKind
  defaultLanguages?: readonly string[]
}

export type SourcesConfig = {
  origins?: OriginRegistration[]
  /** Optional fetch override (e.g. SOCKS-routed fetch on Coolify ingest). */
  fetch?: typeof fetch
  searchTimeoutMs?: number
  enrichBudgetMs?: number
  circuitBreakerThreshold?: number
  circuitBreakerCooldownMs?: number
  identityTrustedIds?: ReadonlySet<string>
}

export type FetchAssetResult = {
  bytes: ArrayBuffer
  contentType: string
  status: number
  headers: Headers
}

export interface Sources {
  readonly directory: readonly SourceDescriptor[]
  search(query: string, opts?: { limit?: number, sourceIds?: string[] }): Promise<ImportSearchResult>
  listing(ref: SourceListingRef): ListingHandle
  pages(sourceId: string, chapterId: string): Promise<SourceChapterPage[]>
  fallback(input: FallbackInput): Promise<DiscoverFallbackResult>
  assetHeaders(url: string, options?: { sourceId?: string }): Record<string, string>
  fetchAsset(
    url: string,
    opts?: {
      onResponse?: (status: number, headers: Headers) => Promise<void>
      maxBytes?: number
      sourceId?: string
    }
  ): Promise<FetchAssetResult>
  describe(sourceId: string): SourceDescriptor
  circuitStatus(sourceId: string): CircuitBreakerStatus
}

function sniffRasterImageContentType(bytes: ArrayBuffer): string | null {
  const view = new Uint8Array(bytes)
  if (view.length >= 3 && view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    view.length >= 8
    && view[0] === 0x89
    && view[1] === 0x50
    && view[2] === 0x4e
    && view[3] === 0x47
  ) {
    return 'image/png'
  }
  if (
    view.length >= 12
    && view[0] === 0x52
    && view[1] === 0x49
    && view[2] === 0x46
    && view[3] === 0x46
    && view[8] === 0x57
    && view[9] === 0x45
    && view[10] === 0x42
    && view[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

function shouldRecordFailure(err: unknown): boolean {
  return !(err instanceof SourceError && err.code === 'NOT_FOUND')
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SourceError(message, 'TIMEOUT')), ms)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function registerOrigins(origins: OriginRegistration[]): MangaSourceRegistry {
  const registry = new MangaSourceRegistry()
  for (const origin of origins) {
    registry.register(origin.source, {
      kind: origin.kind,
      defaultLanguages: origin.defaultLanguages ?? ['en']
    })
  }
  return registry
}

class SourcesImpl implements Sources {
  private readonly registry: MangaSourceRegistry
  private readonly circuitBreaker: CircuitBreaker
  private readonly searchTimeoutMs: number
  private readonly enrichBudgetMs: number
  private readonly identityTrustedIds: ReadonlySet<string>
  private readonly pageHttp: HttpClient

  constructor(options: SourcesConfig = {}) {
    const fetchCtx = options.fetch ? { fetch: options.fetch } : {}
    this.pageHttp = new HttpClient({
      timeoutMs: 30_000,
      retry: 3,
      fetch: options.fetch
    })
    this.registry = options.origins
      ? registerOrigins(options.origins)
      : createDefaultRegistry(BUILTIN_SOURCES, fetchCtx)
    this.circuitBreaker = new CircuitBreaker(
      options.circuitBreakerThreshold,
      options.circuitBreakerCooldownMs
    )
    this.searchTimeoutMs = options.searchTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS
    this.enrichBudgetMs = options.enrichBudgetMs ?? DEFAULT_ENRICH_BUDGET_MS
    this.identityTrustedIds = options.identityTrustedIds ?? IDENTITY_TRUSTED_SOURCE_IDS
  }

  get directory(): readonly SourceDescriptor[] {
    return this.registry.ids().map(id => this.describe(id))
  }

  describe(sourceId: string): SourceDescriptor {
    const source = this.registry.get(sourceId)
    const kind = this.registry.kindOf(sourceId)
    const defaultLanguages = this.registry.defaultLanguagesOf(sourceId)
    if (!source || !kind || !defaultLanguages) {
      throw new SourceError(`Source not registered: ${sourceId}`, 'UNKNOWN_SOURCE')
    }
    return {
      id: source.id,
      name: source.name,
      kind,
      defaultLanguages
    }
  }

  isContentSource(sourceId: string): boolean {
    return this.registry.kindOf(sourceId) === 'content'
  }

  circuitStatus(sourceId: string): CircuitBreakerStatus {
    this.describe(sourceId)
    return this.circuitBreaker.getStatus(sourceId)
  }

  async search(
    query: string,
    opts: { limit?: number, sourceIds?: string[] } = {}
  ): Promise<ImportSearchResult> {
    const trimmed = query.trim()
    if (!trimmed) {
      throw new SourceError('Query is required', 'INVALID_QUERY')
    }

    const limit = opts.limit ?? 5
    const all = this.registry.listByKind()
    const origins = opts.sourceIds
      ? opts.sourceIds
        .map(id => this.registry.get(id))
        .filter((source): source is MangaSource => source !== undefined)
      : all

    const settled = await Promise.allSettled(
      origins.map(async (source) => {
        if (this.circuitBreaker.isTripped(source.id)) {
          return {
            sourceId: source.id,
            sourceName: source.name,
            durationMs: 0,
            results: [] as SourceSearchResult[],
            error: 'circuit open'
          }
        }
        const start = Date.now()
        try {
          const result = await withTimeout(
            source.searchManga(trimmed, { limit }),
            this.searchTimeoutMs,
            'Search timeout'
          )
          this.circuitBreaker.recordSuccess(source.id)
          return {
            sourceId: source.id,
            sourceName: source.name,
            durationMs: Date.now() - start,
            results: result.data
          }
        } catch (err) {
          if (shouldRecordFailure(err)) {
            this.circuitBreaker.recordFailure(source.id)
          }
          throw err
        }
      })
    )

    const batches: OriginSearchBatch[] = settled.map((result, i) => {
      const source = origins[i]!
      if (result.status === 'fulfilled') {
        return result.value
      }
      return {
        sourceId: source.id,
        sourceName: source.name,
        durationMs: 0,
        results: [],
        error: result.reason instanceof Error ? result.reason.message : String(result.reason)
      }
    })

    const originErrors: OriginError[] = batches
      .filter(batch => batch.error)
      .map(batch => ({
        sourceId: batch.sourceId,
        sourceName: batch.sourceName,
        message: batch.error!
      }))

    const enrichDeadline = Date.now() + this.enrichBudgetMs
    const enrichedBatches = await Promise.all(
      batches.map(async (batch) => {
        if (batch.error || batch.results.length === 0) return []
        const source = this.registry.get(batch.sourceId)
        if (!source) return []
        return enrichSearchBatch(source, batch.results, trimmed, {
          deadlineMs: enrichDeadline,
          fetchChapters: false,
          maxDetailFetches: 3
        })
      })
    )

    const grouped = groupSearchResults(
      propagateMetadata(enrichedBatches.flat(), this.identityTrustedIds),
      trimmed,
      this.identityTrustedIds
    )
    const groups = pickableGroups(grouped, id => this.isContentSource(id))

    const contentBatches = batches.filter(batch => this.isContentSource(batch.sourceId))

    return { groups, batches: contentBatches, originErrors }
  }

  listing(ref: SourceListingRef): ListingHandle {
    const source = this.registry.get(ref.sourceId)
    const kind = this.registry.kindOf(ref.sourceId)
    if (!source || !kind) {
      throw new SourceError(`Source not registered: ${ref.sourceId}`, 'UNKNOWN_SOURCE')
    }

    return {
      ref,
      kind,
      manga: () => source.getManga(ref.listingId),
      chapters: async (opts) => {
        if (kind === 'metadata') {
          throw new SourceError(
            `Source "${ref.sourceId}" is a Metadata Source`,
            'NOT_CONTENT'
          )
        }
        return source.getMangaChapters(ref.listingId, opts)
      },
      pages: async (chapterId) => {
        if (kind === 'metadata') {
          throw new SourceError(
            `Source "${ref.sourceId}" is a Metadata Source`,
            'NOT_CONTENT'
          )
        }
        return source.getChapterPages(chapterId)
      }
    }
  }

  async pages(sourceId: string, chapterId: string): Promise<SourceChapterPage[]> {
    return this.listing({ sourceId, listingId: '' }).pages(chapterId)
  }

  async fallback(input: FallbackInput): Promise<DiscoverFallbackResult> {
    if (input.titles.every(title => !title.trim())) {
      throw new SourceError('Fallback requires at least one title', 'INVALID_QUERY')
    }

    const local: LocalInventory = buildLocalInventory({
      title: input.titles[0] ?? null,
      description: input.descriptions[0] ?? null,
      canonicalOriginalTitle: input.canonicalOriginalTitle,
      translationTitles: input.titles.slice(1).map(title => ({ title })),
      translationDescriptions: input.descriptions.slice(1),
      sourceTitles: input.titles
    })
    if (input.canonicalMatchKey?.trim()) {
      local.matchKeys.add(input.canonicalMatchKey.trim())
    }

    const displayTitle = input.titles[0] ?? null
    const searchQueries = expandSearchQueries(displayTitle, input.canonicalOriginalTitle ?? null)

    return discoverFallbackCandidates(
      {
        local,
        searchQueries,
        existingSourceIds: input.alreadyLinked
      },
      {
        searchManga: async (query, options) => {
          const { batches } = await this.search(query, {
            limit: options.limit,
            sourceIds: this.registry.ids().filter(id => this.isContentSource(id))
          })
          return batches.map(batch => ({
            data: batch.results,
            sourceId: batch.sourceId,
            sourceName: batch.sourceName,
            durationMs: batch.durationMs
          }))
        },
        getManga: getMangaFromSource(id => this.registry.require(id)),
        getMangaChapters: async (sourceId, sourceMangaId) => {
          const listing = this.listing({ sourceId, listingId: sourceMangaId })
          return listing.chapters()
        },
        isFullSource: id => this.isContentSource(id)
      }
    )
  }

  assetHeaders(url: string, options?: { sourceId?: string }): Record<string, string> {
    return assetHeaders(url, options)
  }

  async fetchAsset(
    url: string,
    opts?: {
      onResponse?: (status: number, headers: Headers) => Promise<void>
      maxBytes?: number
      sourceId?: string
    }
  ): Promise<FetchAssetResult> {
    const maxBytes = opts?.maxBytes ?? DEFAULT_FETCH_ASSET_MAX_BYTES
    const response = await this.pageHttp.request(url, {
      headers: assetHeaders(url, { sourceId: opts?.sourceId })
    })
    await opts?.onResponse?.(response.status, response.headers)
    assertStatus(response.status, 'Source page', url)
    const bytes = await readArrayBufferWithLimit(response, maxBytes)
    const rawType = response.headers.get('content-type') ?? 'application/octet-stream'
    const headerType = rawType.split(';')[0]?.trim().toLowerCase() || 'application/octet-stream'
    const contentType = sniffRasterImageContentType(bytes)
    if (!contentType) {
      throw new SourceError(
        `Source page is not an image (${headerType}): ${url}`,
        'UPSTREAM_ERROR'
      )
    }
    return {
      bytes,
      contentType,
      status: response.status,
      headers: response.headers
    }
  }
}

export function createSources(options: SourcesConfig = {}): Sources {
  return new SourcesImpl(options)
}

export type {
  DiscoverFallbackResult,
  FallbackCandidatePayload,
  FallbackNearMiss,
  MangaSearchGroup
}
