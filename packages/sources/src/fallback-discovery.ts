import type { MangaSource } from './interface'
import {
  candidateFromSearch,
  collectDescriptionTexts,
  coreSearchTitle,
  pickDisplayDescription,
  scoreFallbackCandidate,
  toCandidatePayload,
  type DescriptionSource,
  type FallbackCandidateInput,
  type FallbackCandidatePayload,
  type FallbackScoreResult,
  type LocalInventory
} from './match-score'
import type { AggregatedResult } from './orchestrator'
import { MangaStatus } from './constants'
import type { SourceManga, SourceSearchOptions, SourceSearchResult } from './types'

/**
 * Product Fallback discovery: search, enrich, score, then High / Mid / near-miss.
 *
 * Distinct from {@link SourceOrchestrator} first-hit chapter lookup.
 * This module does not persist Catalog links — the caller auto-links High
 * and stores Mid on the Job.
 */

export const DEFAULT_MAX_AUTO_LINKS = 3
export const DEFAULT_MAX_SEARCH_QUERIES = 3
/** Match Import search breadth so franchise Part listings are not cut off. */
export const DEFAULT_SEARCH_LIMIT = 20
export const DEFAULT_ENRICH_TOP_N = 10
export const DEFAULT_ENRICH_CONCURRENCY = 4
export const DEFAULT_DETAIL_TIMEOUT_MS = 8_000

interface WorkingCandidate extends FallbackCandidateInput {
  searchResult: SourceSearchResult
}

export type { FallbackCandidatePayload } from './match-score'

export interface FallbackNearMiss {
  sourceId: string
  title: string
  combined: number
  reason: string
}

export interface FallbackHighCandidate {
  payload: FallbackCandidatePayload
  sourceManga?: SourceManga
}

export interface DiscoverFallbackResult {
  high: FallbackHighCandidate[]
  mid: FallbackCandidatePayload[]
  nearMisses: FallbackNearMiss[]
  libraryDescription: string | null
}

export interface DiscoverFallbackInput {
  local: LocalInventory
  searchQueries: string[]
  existingSourceIds: Iterable<string>
}

export interface FallbackDiscoveryDeps {
  searchManga: (
    query: string,
    options: SourceSearchOptions,
    orchOpts: { aggregate: true }
  ) => Promise<AggregatedResult<SourceSearchResult[]>[]>
  getManga: (sourceId: string, sourceMangaId: string) => Promise<SourceManga>
  getMangaChapters?: (
    sourceId: string,
    sourceMangaId: string
  ) => Promise<{ total: number }>
  isFullSource: (sourceId: string) => boolean
  onEnrichError?: (info: {
    sourceId: string
    sourceMangaId: string
    error: string
  }) => void
}

export interface DiscoverFallbackOptions {
  maxAutoLinks?: number
  searchLimit?: number
  enrichTopN?: number
  enrichConcurrency?: number
  detailTimeoutMs?: number
}

export function expandSearchQueries(
  title: string | null,
  canonicalOriginalTitle: string | null,
  max = DEFAULT_MAX_SEARCH_QUERIES
): string[] {
  const out: string[] = []
  const add = (value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (!trimmed) return
    if (!out.some(existing => existing.toLowerCase() === trimmed.toLowerCase())) {
      out.push(trimmed)
    }
  }

  add(title)
  add(title ? coreSearchTitle(title) : null)
  add(canonicalOriginalTitle)
  return out.slice(0, max)
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0

  async function worker() {
    while (index < items.length) {
      const current = index++
      results[current] = await fn(items[current]!)
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker()
  )
  await Promise.all(workers)
  return results
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Detail fetch timeout')), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function needsDetailEnrichment(candidate: WorkingCandidate): boolean {
  if (candidate.sourceId === 'mangahere') return true
  return !candidate.description?.trim()
}

function toSourceManga(candidate: WorkingCandidate): SourceManga | undefined {
  if (!candidate.translations) return undefined
  return {
    id: candidate.sourceMangaId,
    title: candidate.title,
    description: candidate.description,
    status: candidate.searchResult.status ?? MangaStatus.Ongoing,
    tags: candidate.searchResult.tags,
    author: candidate.searchResult.author ?? null,
    artist: null,
    coverUrl: candidate.coverUrl,
    startYear: candidate.searchResult.startYear ?? null,
    translations: candidate.translations
  }
}

function applyDetail(
  candidate: WorkingCandidate,
  sourceManga: SourceManga
): WorkingCandidate {
  const descriptionTexts = collectDescriptionTexts(
    sourceManga.description,
    sourceManga.translations
  )
  const descriptionSource: DescriptionSource = descriptionTexts.length > 0 ? 'detail' : 'missing'

  return {
    ...candidate,
    title: sourceManga.title || candidate.title,
    description: pickDisplayDescription(sourceManga.description, sourceManga.translations),
    coverUrl: sourceManga.coverUrl ?? candidate.coverUrl,
    translations: sourceManga.translations,
    descriptionSource
  }
}

function candidateKey(candidate: WorkingCandidate): string {
  return `${candidate.sourceId}:${candidate.sourceMangaId}`
}

async function resolveChapterCount(
  candidate: WorkingCandidate,
  getMangaChapters: FallbackDiscoveryDeps['getMangaChapters'],
  detailTimeoutMs: number
): Promise<WorkingCandidate> {
  if (candidate.chapterCount != null || !getMangaChapters) {
    return candidate
  }

  try {
    const chapters = await withTimeout(
      getMangaChapters(candidate.sourceId, candidate.sourceMangaId),
      detailTimeoutMs
    )
    return { ...candidate, chapterCount: chapters.total }
  } catch {
    return candidate
  }
}

/**
 * Discover extra Sources for an existing Manga: aggregate search, score,
 * enrich thin hits, return High (auto-link) / Mid (admin review) / near-miss.
 */
export async function discoverFallbackCandidates(
  input: DiscoverFallbackInput,
  deps: FallbackDiscoveryDeps,
  options: DiscoverFallbackOptions = {}
): Promise<DiscoverFallbackResult> {
  const maxAutoLinks = options.maxAutoLinks ?? DEFAULT_MAX_AUTO_LINKS
  const searchLimit = options.searchLimit ?? DEFAULT_SEARCH_LIMIT
  const enrichTopN = options.enrichTopN ?? DEFAULT_ENRICH_TOP_N
  const enrichConcurrency = options.enrichConcurrency ?? DEFAULT_ENRICH_CONCURRENCY
  const detailTimeoutMs = options.detailTimeoutMs ?? DEFAULT_DETAIL_TIMEOUT_MS

  const existingSourceIds = new Set(input.existingSourceIds)
  const candidateMap = new Map<string, WorkingCandidate>()

  for (const query of input.searchQueries) {
    const searchResults = await deps.searchManga(
      query,
      { limit: searchLimit },
      { aggregate: true }
    )

    for (const result of searchResults) {
      if (!deps.isFullSource(result.sourceId)) continue
      if (existingSourceIds.has(result.sourceId)) continue

      for (const hit of result.data) {
        const key = `${result.sourceId}:${hit.id}`
        if (candidateMap.has(key)) continue
        candidateMap.set(key, {
          ...candidateFromSearch(result.sourceId, hit, result.sourceName),
          searchResult: hit
        })
      }
    }
  }

  const preliminary = [...candidateMap.values()].map((candidate) => {
    const score = scoreFallbackCandidate(input.local, candidate)
    return { candidate, score }
  })

  preliminary.sort((a, b) => {
    if (b.score.titleScore !== a.score.titleScore) {
      return b.score.titleScore - a.score.titleScore
    }
    return b.score.combined - a.score.combined
  })

  const enrichTargets = preliminary
    .filter(({ candidate }) => needsDetailEnrichment(candidate))
    .slice(0, enrichTopN)
    .map(({ candidate }) => candidate)

  const enrichedByKey = new Map<string, WorkingCandidate>()
  if (enrichTargets.length > 0) {
    const enriched = await mapPool(enrichTargets, enrichConcurrency, async (candidate) => {
      try {
        const sourceManga = await withTimeout(
          deps.getManga(candidate.sourceId, candidate.sourceMangaId),
          detailTimeoutMs
        )
        return applyDetail(candidate, sourceManga)
      } catch (error) {
        deps.onEnrichError?.({
          sourceId: candidate.sourceId,
          sourceMangaId: candidate.sourceMangaId,
          error: String(error)
        })
        return candidate
      }
    })
    for (const candidate of enriched) {
      enrichedByKey.set(candidateKey(candidate), candidate)
    }
  }

  const scored: Array<{ candidate: WorkingCandidate, score: FallbackScoreResult }> = []
  for (const entry of preliminary) {
    const candidate = enrichedByKey.get(candidateKey(entry.candidate)) ?? entry.candidate
    scored.push({
      candidate,
      score: scoreFallbackCandidate(input.local, candidate)
    })
  }

  scored.sort((a, b) => b.score.combined - a.score.combined)

  const high: FallbackHighCandidate[] = []
  const mid: FallbackCandidatePayload[] = []
  const reviewCandidates: WorkingCandidate[] = []
  let highCount = 0

  for (const { candidate, score } of scored) {
    switch (score.tier) {
      case 'low':
        continue
      case 'high': {
        if (highCount >= maxAutoLinks) continue
        highCount += 1
        reviewCandidates.push(candidate)
        continue
      }
      case 'mid':
        reviewCandidates.push(candidate)
        continue
      default: {
        const _exhaustive: never = score.tier
        throw new Error(`Unhandled fallback tier: ${String(_exhaustive)}`)
      }
    }
  }

  const resolvedByKey = new Map<string, WorkingCandidate>()
  if (reviewCandidates.length > 0) {
    const resolved = await mapPool(
      reviewCandidates,
      enrichConcurrency,
      candidate => resolveChapterCount(candidate, deps.getMangaChapters, detailTimeoutMs)
    )
    for (const candidate of resolved) {
      resolvedByKey.set(candidateKey(candidate), candidate)
    }
  }

  for (const { candidate, score } of scored) {
    switch (score.tier) {
      case 'low':
        continue
      case 'high': {
        if (high.length >= maxAutoLinks) continue
        const resolved = resolvedByKey.get(candidateKey(candidate)) ?? candidate
        high.push({
          payload: toCandidatePayload(resolved, score),
          sourceManga: toSourceManga(resolved)
        })
        continue
      }
      case 'mid': {
        const resolved = resolvedByKey.get(candidateKey(candidate)) ?? candidate
        mid.push(toCandidatePayload(resolved, score))
        continue
      }
      default: {
        const _exhaustive: never = score.tier
        throw new Error(`Unhandled fallback tier: ${String(_exhaustive)}`)
      }
    }
  }

  const nearMisses = scored
    .filter(({ score }) => score.tier === 'low')
    .slice(0, 5)
    .map(({ candidate, score }) => ({
      sourceId: candidate.sourceId,
      title: candidate.title,
      combined: score.combined,
      reason: score.reason
    }))

  return {
    high,
    mid,
    nearMisses,
    libraryDescription: input.local.displayDescription
  }
}

/** Convenience: getManga from a MangaSource lookup. */
export function getMangaFromSource(
  getSource: (sourceId: string) => MangaSource
): FallbackDiscoveryDeps['getManga'] {
  return (sourceId, sourceMangaId) => getSource(sourceId).getManga(sourceMangaId)
}
