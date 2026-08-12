import {
  FULL_SOURCE_IDS,
  manga,
  mangaSources,
  mangaTranslations
} from '@skald-scan/shared'
import type { SourceManga, SourceSearchResult } from '@skald-scan/sources'
import { MangaStatus } from '@skald-scan/sources'
import { eq } from 'drizzle-orm'

import {
  buildLocalInventory,
  candidateFromSearch,
  collectDescriptionTexts,
  pickDisplayDescription,
  scoreFallbackCandidate,
  toCandidatePayload,
  type DescriptionSource,
  type FallbackCandidateInput,
  type FallbackCandidatePayload
} from '../utils/fallback-score'
import { getSource, getSourceOrchestrator } from '../utils/sources'
import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/storage'
import type { ResolveFallbackQueueMessage } from '../utils/storage'
import type { SyncQueueRuntimeEnv } from '../utils/sync-queue'
import { useDrizzle } from '../utils/drizzle'
import { logger } from '../utils/logger'
import { linkMangaSource } from './link-manga-source'

const MAX_AUTO_LINKS = 3
const MAX_SEARCH_QUERIES = 3
const SEARCH_LIMIT = 5
const ENRICH_TOP_N = 10
const ENRICH_CONCURRENCY = 4
const DETAIL_TIMEOUT_MS = 8_000

interface WorkingCandidate extends FallbackCandidateInput {
  searchResult: SourceSearchResult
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

function expandSearchQueries(
  title: string | null,
  canonicalOriginalTitle: string | null
): string[] {
  const out: string[] = []
  const add = (value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (!trimmed) return
    if (!out.some(existing => existing.toLowerCase() === trimmed.toLowerCase())) {
      out.push(trimmed)
    }
  }

  add(canonicalOriginalTitle)
  add(title)
  return out.slice(0, MAX_SEARCH_QUERIES)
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

async function enrichCandidate(candidate: WorkingCandidate): Promise<WorkingCandidate> {
  try {
    const sourceManga = await withTimeout(
      getSource(candidate.sourceId).getManga(candidate.sourceMangaId),
      DETAIL_TIMEOUT_MS
    )
    return applyDetail(candidate, sourceManga)
  } catch (error) {
    logger.warn('Fallback candidate detail fetch failed', {
      sourceId: candidate.sourceId,
      sourceMangaId: candidate.sourceMangaId,
      error: String(error)
    })
    return candidate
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

export async function handleResolveFallback(
  message: ResolveFallbackQueueMessage,
  env: SyncQueueRuntimeEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId))) {
    return
  }

  const db = useDrizzle(env.DB)

  try {
    const mangaRow = await db.select({
      title: manga.title,
      description: manga.description,
      canonicalMatchKey: manga.canonicalMatchKey,
      canonicalOriginalTitle: manga.canonicalOriginalTitle
    })
      .from(manga)
      .where(eq(manga.id, message.mangaId))
      .get()

    if (!mangaRow) {
      throw new Error(`Manga not found: ${message.mangaId}`)
    }

    const translationRows = await db.select({
      title: mangaTranslations.title,
      description: mangaTranslations.description,
      altTitles: mangaTranslations.altTitles
    })
      .from(mangaTranslations)
      .where(eq(mangaTranslations.mangaId, message.mangaId))
      .all()

    const sourceRows = await db.select({
      sourceId: mangaSources.sourceId,
      originalTitle: mangaSources.originalTitle,
      perLocaleTitles: mangaSources.perLocaleTitles
    })
      .from(mangaSources)
      .where(eq(mangaSources.mangaId, message.mangaId))
      .all()

    const existingSourceIds = new Set(sourceRows.map(row => row.sourceId))

    const sourceTitles: string[] = []
    for (const row of sourceRows) {
      if (row.originalTitle?.trim()) sourceTitles.push(row.originalTitle.trim())
      if (row.perLocaleTitles) {
        try {
          const parsed = JSON.parse(row.perLocaleTitles) as Record<string, string>
          for (const value of Object.values(parsed)) {
            if (value?.trim()) sourceTitles.push(value.trim())
          }
        } catch {
          // ignore malformed perLocaleTitles
        }
      }
    }

    const local = buildLocalInventory({
      title: mangaRow.title,
      description: mangaRow.description,
      canonicalOriginalTitle: mangaRow.canonicalOriginalTitle,
      translationTitles: translationRows,
      translationDescriptions: translationRows.map(row => row.description),
      sourceTitles
    })

    const orchestrator = getSourceOrchestrator()
    const searchQueries = expandSearchQueries(mangaRow.title, mangaRow.canonicalOriginalTitle)

    const candidateMap = new Map<string, WorkingCandidate>()
    for (const query of searchQueries) {
      const searchResults = await orchestrator.searchManga(
        query,
        { limit: SEARCH_LIMIT },
        { aggregate: true }
      )

      for (const result of searchResults) {
        if (!FULL_SOURCE_IDS.has(result.sourceId)) continue
        if (existingSourceIds.has(result.sourceId)) continue

        for (const hit of result.data) {
          const key = `${result.sourceId}:${hit.id}`
          if (candidateMap.has(key)) continue
          candidateMap.set(key, {
            ...candidateFromSearch(result.sourceId, hit),
            searchResult: hit
          })
        }
      }
    }

    const preliminary = [...candidateMap.values()].map((candidate) => {
      const score = scoreFallbackCandidate(local, candidate)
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
      .slice(0, ENRICH_TOP_N)
      .map(({ candidate }) => candidate)

    const enrichedByKey = new Map<string, WorkingCandidate>()
    if (enrichTargets.length > 0) {
      const enriched = await mapPool(enrichTargets, ENRICH_CONCURRENCY, enrichCandidate)
      for (const candidate of enriched) {
        enrichedByKey.set(`${candidate.sourceId}:${candidate.sourceMangaId}`, candidate)
      }
    }

    const scored: Array<{ candidate: WorkingCandidate, score: ReturnType<typeof scoreFallbackCandidate> }> = []
    for (const entry of preliminary) {
      const key = `${entry.candidate.sourceId}:${entry.candidate.sourceMangaId}`
      const candidate = enrichedByKey.get(key) ?? entry.candidate
      const score = scoreFallbackCandidate(local, candidate)
      scored.push({ candidate, score })
    }

    scored.sort((a, b) => b.score.combined - a.score.combined)

    const autoLinked: FallbackCandidatePayload[] = []
    const midCandidates: FallbackCandidatePayload[] = []
    let autoLinkCount = 0

    for (const { candidate, score } of scored) {
      if (score.tier === 'low') {
        continue
      }

      const payload = toCandidatePayload(candidate, score)

      if (score.tier === 'high' && autoLinkCount < MAX_AUTO_LINKS) {
        try {
          await linkMangaSource(db, env, {
            mangaId: message.mangaId,
            sourceId: candidate.sourceId,
            sourceMangaId: candidate.sourceMangaId,
            sourceManga: toSourceManga(candidate)
          })
          autoLinked.push(payload)
          autoLinkCount++
          existingSourceIds.add(candidate.sourceId)

          logger.info('Fallback source auto-linked', {
            mangaId: message.mangaId,
            sourceId: candidate.sourceId,
            sourceMangaId: candidate.sourceMangaId,
            title: candidate.title
          })
        } catch (error) {
          logger.warn('Fallback auto-link failed', {
            mangaId: message.mangaId,
            sourceId: candidate.sourceId,
            sourceMangaId: candidate.sourceMangaId,
            error: String(error)
          })
        }
        continue
      }

      if (score.tier === 'mid') {
        midCandidates.push(payload)
      }
    }

    if (autoLinkCount === 0 && midCandidates.length === 0) {
      const nearMisses = scored
        .filter(({ score }) => score.tier === 'low')
        .slice(0, 5)
        .map(({ candidate, score }) => ({
          sourceId: candidate.sourceId,
          title: candidate.title,
          combined: score.combined,
          reason: score.reason
        }))

      logger.info('No fallback sources found', {
        mangaId: message.mangaId,
        title: mangaRow.canonicalOriginalTitle ?? mangaRow.title,
        nearMisses
      })
    }

    await completeQueueJob(env.DB, message.jobId, {
      mangaId: message.mangaId,
      autoLinked,
      candidates: midCandidates,
      libraryDescription: local.displayDescription
    })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}
