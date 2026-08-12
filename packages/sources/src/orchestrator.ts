import type { MangaSource } from './interface'
import type { MangaSourceRegistry } from './registry'
import type { SourceSearchOptions, SourceSearchResult, SourceManga, SourceChapterOptions, SourceChapter, SourceChapterPage } from './types'
import { SourceError } from './types'

/**
 * Result from a single source in an orchestrated lookup.
 */
export interface AggregatedResult<T> {
  data: T
  sourceId: string
  sourceName: string
  durationMs: number
}

/**
 * Options controlling multi-source behavior.
 */
export interface OrchestratorOptions {
  sources?: string[]
  aggregate?: boolean
  maxSources?: number
}

function shouldRecordFailure(err: unknown): boolean {
  return !(err instanceof SourceError && err.code === 'NOT_FOUND')
}

/**
 * Circuit breaker that tracks consecutive failures per source.
 * After `threshold` consecutive failures, the source is blocked for `cooldownMs`.
 * A single success resets the failure counter.
 */
class CircuitBreaker {
  private failures = new Map<string, { count: number; blockedUntil: number }>()

  constructor(
    private readonly threshold: number = 3,
    private readonly cooldownMs: number = 60_000
  ) {}

  isTripped(sourceId: string): boolean {
    const entry = this.failures.get(sourceId)
    if (!entry) return false
    if (Date.now() >= entry.blockedUntil) {
      this.failures.delete(sourceId)
      return false
    }
    return entry.count >= this.threshold
  }

  recordFailure(sourceId: string): void {
    const entry = this.failures.get(sourceId) ?? { count: 0, blockedUntil: 0 }
    entry.count += 1
    if (entry.count >= this.threshold) {
      entry.blockedUntil = Date.now() + this.cooldownMs
    }
    this.failures.set(sourceId, entry)
  }

  recordSuccess(sourceId: string): void {
    this.failures.delete(sourceId)
  }
}

/**
 * Orchestrates multi-source manga lookups with automatic fallback.
 * When one source fails (404, DMCA, timeout), tries the next source.
 *
 * Uses a built-in circuit breaker to skip dead providers after consecutive
 * failures, preventing wasted time on unreachable sources.
 *
 * @example
 * ```ts
 * const orch = new SourceOrchestrator(createDefaultRegistry())
 * // Search across all sources
 * const results = await orch.searchManga('Naruto', {}, { aggregate: true })
 * // Get chapters — tries MangaDex first, falls back to others
 * const chapters = await orch.getMangaChapters('Pandora Hearts')
 * ```
 */
export class SourceOrchestrator {
  private readonly circuitBreaker: CircuitBreaker

  constructor(
    private readonly registry: MangaSourceRegistry,
    options?: { circuitBreakerThreshold?: number; circuitBreakerCooldownMs?: number }
  ) {
    this.circuitBreaker = new CircuitBreaker(
      options?.circuitBreakerThreshold,
      options?.circuitBreakerCooldownMs
    )
  }

  /** Get the ordered list of sources to try */
  private getSources(opts: OrchestratorOptions = {}): MangaSource[] {
    if (opts.sources) {
      return opts.sources.map(id => this.registry.get(id)).filter((s): s is MangaSource => s !== undefined)
    }
    return this.registry.listByPriority()
  }

  /**
   * Search across multiple sources.
   * @param query - Search query
   * @param options - Search options (limit, offset, contentRating)
   * @param orchOpts - Orchestrator options (aggregate, sources, maxSources)
   * @returns Array of results, one per source that responded
   */
  async searchManga(query: string, options: SourceSearchOptions = {}, orchOpts: OrchestratorOptions = {}): Promise<AggregatedResult<SourceSearchResult[]>[]> {
    const sources = this.getSources(orchOpts)
    const results: AggregatedResult<SourceSearchResult[]>[] = []
    for (const source of sources) {
      if (this.circuitBreaker.isTripped(source.id)) {
        console.warn(`[Orchestrator] ${source.id} circuit breaker tripped, skipping`)
        continue
      }
      try {
        const start = Date.now()
        const response = await source.searchManga(query, options)
        this.circuitBreaker.recordSuccess(source.id)
        results.push({ data: response.data, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start })
        if (!orchOpts.aggregate && results.length > 0) return results
        if (orchOpts.maxSources && results.length >= orchOpts.maxSources) break
      } catch (err) {
        if (shouldRecordFailure(err)) {
          this.circuitBreaker.recordFailure(source.id)
        }
        console.warn(`[Orchestrator] ${source.id}.searchManga failed:`, String(err))
      }
    }
    return results
  }

  /**
   * Get manga info from the first source that has it.
   * Searches by title, then fetches full info from the first source that returns a match.
   */
  async getManga(title: string, orchOpts: OrchestratorOptions = {}): Promise<AggregatedResult<SourceManga> | null> {
    const sources = this.getSources(orchOpts)
    for (const source of sources) {
      if (this.circuitBreaker.isTripped(source.id)) {
        console.warn(`[Orchestrator] ${source.id} circuit breaker tripped, skipping`)
        continue
      }
      try {
        const search = await source.searchManga(title, { limit: 1 })
        if (search.data.length === 0) continue
        const start = Date.now()
        const manga = await source.getManga(search.data[0]!.id)
        this.circuitBreaker.recordSuccess(source.id)
        return { data: manga, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
      } catch (err) {
        if (shouldRecordFailure(err)) {
          this.circuitBreaker.recordFailure(source.id)
        }
        console.warn(`[Orchestrator] ${source.id}.getManga failed:`, String(err))
      }
    }
    return null
  }

  /**
   * Get chapters with fallback. Prefers sources that have available (non-DMCA) chapters.
   * @returns The first source that returns chapters, or null if all fail.
   */
  async getMangaChapters(title: string, options: SourceChapterOptions = {}, orchOpts: OrchestratorOptions = {}): Promise<AggregatedResult<SourceChapter[]> | null> {
    const sources = this.getSources(orchOpts)
    let bestResult: AggregatedResult<SourceChapter[]> | null = null
    let bestAvailableCount = 0

    for (const source of sources) {
      if (this.circuitBreaker.isTripped(source.id)) {
        console.warn(`[Orchestrator] ${source.id} circuit breaker tripped, skipping`)
        continue
      }
      try {
        const search = await source.searchManga(title, { limit: 1 })
        if (search.data.length === 0) continue
        const start = Date.now()
        const response = await source.getMangaChapters(search.data[0]!.id, options)
        const availableCount = response.data.filter(c => !c.isUnavailable && c.pagesCount > 0).length

        // If this source has available chapters, return immediately
        if (availableCount > 0) {
          this.circuitBreaker.recordSuccess(source.id)
          return { data: response.data, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
        }

        // Otherwise track the best result so far (most chapters even if unavailable)
        if (!bestResult || response.data.length > bestResult.data.length) {
          bestResult = { data: response.data, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
        }
        this.circuitBreaker.recordSuccess(source.id)
      } catch (err) {
        if (shouldRecordFailure(err)) {
          this.circuitBreaker.recordFailure(source.id)
        }
        console.warn(`[Orchestrator] ${source.id}.getMangaChapters failed:`, String(err))
      }
    }
    return bestResult
  }

  /**
   * Get chapter pages from a specific source.
   * @param sourceId - The source to use
   * @param mangaId - Manga ID in that source's format
   * @param chapterId - Chapter ID in that source's format
   * @returns Pages result or null if the source is unknown, tripped by circuit breaker, or throws.
   */
  async getChapterPages(sourceId: string, mangaId: string, chapterId: string): Promise<AggregatedResult<SourceChapterPage[]> | null> {
    const source = this.registry.get(sourceId)
    if (!source) throw new Error(`Unknown source: ${sourceId}`)

    if (this.circuitBreaker.isTripped(sourceId)) {
      console.warn(`[Orchestrator] ${sourceId} circuit breaker tripped, skipping`)
      return null
    }

    const start = Date.now()
    try {
      const pages = await source.getChapterPages(chapterId)
      this.circuitBreaker.recordSuccess(sourceId)
      return { data: pages, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
    } catch (err) {
      if (shouldRecordFailure(err)) {
        this.circuitBreaker.recordFailure(sourceId)
      }
      console.warn(`[Orchestrator] ${sourceId}.getChapterPages failed:`, String(err))
      return null
    }
  }
}
