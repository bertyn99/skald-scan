import type { MangaSource } from './interface'
import type { MangaSourceRegistry } from './registry'
import type { SourceSearchOptions, SourceSearchResult, SourceManga, SourceChapterOptions, SourceChapter, SourceChapterPage } from './types'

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

/**
 * Orchestrates multi-source manga lookups with automatic fallback.
 * When one source fails (404, DMCA, timeout), tries the next source.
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
  constructor(private readonly registry: MangaSourceRegistry) {}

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
      try {
        const start = Date.now()
        const response = await source.searchManga(query, options)
        results.push({ data: response.data, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start })
        if (!orchOpts.aggregate && results.length > 0) return results
        if (orchOpts.maxSources && results.length >= orchOpts.maxSources) break
      } catch (err) {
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
      try {
        const search = await source.searchManga(title, { limit: 1 })
        if (search.data.length === 0) continue
        const start = Date.now()
        const manga = await source.getManga(search.data[0]!.id)
        return { data: manga, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
      } catch (err) {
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
      try {
        const search = await source.searchManga(title, { limit: 1 })
        if (search.data.length === 0) continue
        const start = Date.now()
        const response = await source.getMangaChapters(search.data[0]!.id, options)
        const availableCount = response.data.filter(c => !c.isUnavailable && c.pagesCount > 0).length

        // If this source has available chapters, return immediately
        if (availableCount > 0) {
          return { data: response.data, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
        }

        // Otherwise track the best result so far (most chapters even if unavailable)
        if (!bestResult || response.data.length > bestResult.data.length) {
          bestResult = { data: response.data, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
        }
      } catch (err) {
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
   */
  async getChapterPages(sourceId: string, mangaId: string, chapterId: string): Promise<AggregatedResult<SourceChapterPage[]> | null> {
    const source = this.registry.get(sourceId)
    if (!source) throw new Error(`Unknown source: ${sourceId}`)
    const start = Date.now()
    const pages = await source.getChapterPages(chapterId)
    return { data: pages, sourceId: source.id, sourceName: source.name, durationMs: Date.now() - start }
  }
}
