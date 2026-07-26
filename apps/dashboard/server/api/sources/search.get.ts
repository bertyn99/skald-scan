import type { SourceSearchResult } from '@skald-scan/sources'
import { BUILTIN_SOURCES, createDefaultRegistry } from '@skald-scan/sources'
import { createError, defineEventHandler } from 'h3'

import {
  enrichSearchBatch,
  groupSearchResults,
  propagateMetadata,
  type MangaSearchGroup
} from '../../utils/enrich-search-results'
import { readEventQuery, requireAdminRole } from '../../utils/storage'

const registry = createDefaultRegistry(BUILTIN_SOURCES)

const SEARCH_TIMEOUT_MS = 8_000
/** Keep total request under the import UI $fetch timeout (30s). */
const ENRICH_BUDGET_MS = 12_000

export interface SourceSearchBatch {
  sourceId: string
  sourceName: string
  durationMs: number
  results: SourceSearchResult[]
  error?: string
}

export interface SourceSearchResponse {
  batches: SourceSearchBatch[]
  groups: MangaSearchGroup[]
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export default defineEventHandler(async (event): Promise<SourceSearchResponse> => {
  requireAdminRole(event)

  const query = readEventQuery(event)
  const q = query.q

  if (!q || typeof q !== 'string' || q.trim().length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Query parameter "q" is required' })
  }

  const limit = typeof query.limit === 'string'
    ? Math.min(Math.max(Number.parseInt(query.limit, 10) || 5, 1), 10)
    : 5

  const sources = registry.listByPriority()

  const settled = await Promise.allSettled(
    sources.map(async (source) => {
      const start = Date.now()
      const result = await withTimeout(
        source.searchManga(q, { limit }),
        SEARCH_TIMEOUT_MS,
        'Search timeout'
      )
      return {
        sourceId: source.id,
        sourceName: source.name,
        durationMs: Date.now() - start,
        results: result.data
      }
    })
  )

  const batches = settled.map((result, i) => {
    const source = sources[i]!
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

  const trimmedQuery = q.trim()
  const enrichDeadline = Date.now() + ENRICH_BUDGET_MS

  const enrichedBatches = await Promise.all(
    batches.map(async (batch, i) => {
      if ('error' in batch || batch.results.length === 0) {
        return []
      }
      const source = sources[i]!
      return enrichSearchBatch(source, batch.results, trimmedQuery, {
        deadlineMs: enrichDeadline,
        fetchChapters: false,
        maxDetailFetches: 3
      })
    })
  )

  const enriched = propagateMetadata(enrichedBatches.flat())
  const groups = groupSearchResults(enriched, trimmedQuery)

  return { batches, groups }
})
