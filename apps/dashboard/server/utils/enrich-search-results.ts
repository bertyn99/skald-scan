import type { MangaSource, SourceSearchResult } from '@skald-scan/sources'
import {
  buildMetadataMatchKey,
  normalizeAuthorKey,
  normalizeMatchKey,
  pickOriginalTitle
} from '@skald-scan/shared'

const DETAIL_TIMEOUT_MS = 4_000
const CHAPTER_TIMEOUT_MS = 3_000
const ENRICH_CONCURRENCY = 4
const TRUSTED_METADATA_SOURCES = new Set(['anilist', 'mangadex'])
const ORIGINAL_SCRIPT_LOCALES = new Set(['ja', 'ko', 'zh', 'ja-ro', 'ko-ro', 'zh-hans', 'zh-hant'])

export interface EnrichedSearchResult extends SourceSearchResult {
  sourceId: string
  sourceName: string
  originalTitle: string | null
  originalLang: string | null
  availableLocales: string[]
  matchKey: string | null
  metadataMatchKey: string | null
  chapterCount: number | null
  author: string | null
  startYear: number | null
}

export interface MangaSearchGroup {
  matchKey: string | null
  metadataMatchKey: string | null
  originalTitle: string | null
  originalLang: string | null
  author: string | null
  startYear: number | null
  entries: EnrichedSearchResult[]
}

function titleGroupKey(entry: Pick<EnrichedSearchResult, 'matchKey' | 'title' | 'id'>): string {
  return entry.matchKey ?? `title:${normalizeMatchKey(entry.title) ?? entry.id}`
}

function applyMetadata(
  result: Omit<EnrichedSearchResult, 'metadataMatchKey'> & { metadataMatchKey?: string | null }
): EnrichedSearchResult {
  const author = result.author ?? null
  const startYear = result.startYear ?? null
  return {
    ...result,
    author,
    startYear,
    metadataMatchKey: buildMetadataMatchKey(author, startYear)
  }
}

function enrichFromTitles(
  result: SourceSearchResult,
  sourceId: string,
  sourceName: string,
  titles: Record<string, string>
): EnrichedSearchResult {
  const { title: originalTitle, lang: originalLang } = pickOriginalTitle(titles)
  const availableLocales = Object.keys(titles)
  const matchKey = normalizeMatchKey(originalTitle) ?? normalizeMatchKey(result.title)

  return applyMetadata({
    ...result,
    sourceId,
    sourceName,
    originalTitle,
    originalLang,
    availableLocales,
    matchKey,
    chapterCount: result.chapterCount ?? null,
    author: result.author ?? null,
    startYear: result.startYear ?? null
  })
}

function enrichFromLocaleTitles(
  result: SourceSearchResult,
  sourceId: string,
  sourceName: string
): EnrichedSearchResult {
  if (result.localeTitles && Object.keys(result.localeTitles).length > 0) {
    return enrichFromTitles(result, sourceId, sourceName, result.localeTitles)
  }

  return applyMetadata({
    ...result,
    sourceId,
    sourceName,
    originalTitle: null,
    originalLang: null,
    availableLocales: [],
    matchKey: normalizeMatchKey(result.title),
    chapterCount: result.chapterCount ?? null,
    author: result.author ?? null,
    startYear: result.startYear ?? null
  })
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Enrichment timeout')), ms)
  })
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer))
}

function hasOriginalScriptLocale(locales: string[]): boolean {
  return locales.some(locale => ORIGINAL_SCRIPT_LOCALES.has(locale))
}

function isEnrichmentComplete(result: EnrichedSearchResult): boolean {
  // English-only search hits still need detail fetch for author/year unless we
  // already have a metadata key or a non-English title for identity matching.
  if (result.metadataMatchKey != null) return true
  if (hasOriginalScriptLocale(result.availableLocales)) return true
  return false
}

/** Score how well a title matches the user's search query (higher = better). */
export function scoreTitleRelevance(title: string | null | undefined, query: string): number {
  if (!title?.trim() || !query.trim()) return 0

  const qKey = normalizeMatchKey(query)
  const tKey = normalizeMatchKey(title)
  if (qKey && tKey) {
    if (tKey === qKey) return 100
    if (tKey.includes(qKey) || qKey.includes(tKey)) return 85
  }

  const tokens = query
    .toLowerCase()
    .split(/[\s\-_]+/)
    .filter(token => token.length > 2)
  if (tokens.length === 0) return 0

  const titleLower = title.toLowerCase()
  const matched = tokens.filter(token => titleLower.includes(token)).length
  return Math.round((matched / tokens.length) * 70)
}

function scoreEntryRelevance(entry: EnrichedSearchResult, query: string): number {
  return Math.max(
    scoreTitleRelevance(entry.title, query),
    scoreTitleRelevance(entry.originalTitle, query)
  )
}

function scoreGroupRelevance(group: MangaSearchGroup, query: string): number {
  const bestEntry = Math.max(...group.entries.map(e => scoreEntryRelevance(e, query)), 0)
  const sourceBonus = Math.min(group.entries.length, 5) * 4
  const metadataBonus = group.metadataMatchKey ? 8 : 0
  const originalBonus = group.originalTitle ? 5 : 0
  return bestEntry + sourceBonus + metadataBonus + originalBonus
}

/**
 * Fill missing start years from trusted metadata sources (AniList, MangaDex)
 * when the author name matches.
 */
export function propagateMetadata(entries: EnrichedSearchResult[]): EnrichedSearchResult[] {
  const yearByAuthor = new Map<string, number>()

  for (const entry of entries) {
    if (!TRUSTED_METADATA_SOURCES.has(entry.sourceId)) continue
    const authorKey = normalizeAuthorKey(entry.author)
    if (authorKey && entry.startYear != null && entry.startYear > 0) {
      yearByAuthor.set(authorKey, entry.startYear)
    }
  }

  return entries.map((entry) => {
    if (entry.metadataMatchKey) return entry

    const authorKey = normalizeAuthorKey(entry.author)
    const propagatedYear = authorKey ? yearByAuthor.get(authorKey) : undefined
    if (propagatedYear == null && entry.startYear == null) return entry

    return applyMetadata({
      ...entry,
      startYear: entry.startYear ?? propagatedYear ?? null
    })
  })
}

async function enrichWithDetail(
  source: MangaSource,
  result: EnrichedSearchResult,
  options: { fetchChapters: boolean, deadlineMs?: number }
): Promise<EnrichedSearchResult> {
  if (isEnrichmentComplete(result)) {
    return result
  }
  if (options.deadlineMs != null && Date.now() >= options.deadlineMs) {
    return result
  }

  try {
    const detail = await withTimeout(source.getManga(result.id), DETAIL_TIMEOUT_MS)
    const titles = Object.keys(detail.translations.titles).length > 0
      ? detail.translations.titles
      : (result.localeTitles ?? {})

    let enriched = enrichFromTitles(
      {
        ...result,
        author: result.author ?? detail.author,
        startYear: result.startYear ?? detail.startYear ?? null
      },
      result.sourceId,
      result.sourceName,
      titles
    )

    if (
      options.fetchChapters
      && enriched.chapterCount == null
      && (options.deadlineMs == null || Date.now() < options.deadlineMs)
    ) {
      try {
        const chapters = await withTimeout(
          source.getMangaChapters(result.id),
          CHAPTER_TIMEOUT_MS
        )
        enriched = applyMetadata({ ...enriched, chapterCount: chapters.total })
      } catch {
        // metadata-only or slow provider — leave null
      }
    }

    return enriched
  } catch {
    return result
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0

  async function worker(): Promise<void> {
    while (index < items.length) {
      const current = index++
      results[current] = await fn(items[current]!)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  )
  return results
}

export type EnrichSearchBatchOptions = {
  /** Wall-clock deadline; detail fetches are skipped once reached. */
  deadlineMs?: number
  /** When false (default for import search), skip chapter-list round-trips. */
  fetchChapters?: boolean
  /** Cap expensive detail fetches per source batch. */
  maxDetailFetches?: number
}

export async function enrichSearchBatch(
  source: MangaSource,
  results: SourceSearchResult[],
  query?: string,
  options: EnrichSearchBatchOptions = {}
): Promise<EnrichedSearchResult[]> {
  const fetchChapters = options.fetchChapters === true
  const maxDetailFetches = options.maxDetailFetches ?? 3
  const preliminary = results.map(r =>
    enrichFromLocaleTitles(r, source.id, source.name)
  )

  let needsDetail = preliminary.filter((r) => {
    if (isEnrichmentComplete(r)) return false
    if (!query?.trim()) return true
    return scoreEntryRelevance(r, query) >= 15
  })

  if (query?.trim()) {
    needsDetail = [...needsDetail]
      .sort((a, b) => scoreEntryRelevance(b, query) - scoreEntryRelevance(a, query))
      .slice(0, maxDetailFetches)
  } else {
    needsDetail = needsDetail.slice(0, maxDetailFetches)
  }

  if (needsDetail.length === 0) {
    return preliminary
  }

  const detailByKey = new Map<string, EnrichedSearchResult>()
  const enrichedNeedsDetail = await mapWithConcurrency(
    needsDetail,
    ENRICH_CONCURRENCY,
    r => enrichWithDetail(source, r, {
      fetchChapters,
      deadlineMs: options.deadlineMs
    })
  )
  for (const entry of enrichedNeedsDetail) {
    detailByKey.set(`${entry.sourceId}:${entry.id}`, entry)
  }

  return preliminary.map((r) => {
    const key = `${r.sourceId}:${r.id}`
    return detailByKey.get(key) ?? r
  })
}

export function groupSearchResults(
  entries: EnrichedSearchResult[],
  query?: string
): MangaSearchGroup[] {
  if (entries.length === 0) return []

  const parent = entries.map((_, index) => index)
  const rank = new Array<number>(entries.length).fill(0)

  function find(index: number): number {
    let root = index
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]!]!
      root = parent[root]!
    }
    return root
  }

  function union(a: number, b: number): void {
    const rootA = find(a)
    const rootB = find(b)
    if (rootA === rootB) return
    if (rank[rootA]! < rank[rootB]!) {
      parent[rootA] = rootB
    } else if (rank[rootA]! > rank[rootB]!) {
      parent[rootB] = rootA
    } else {
      parent[rootB] = rootA
      rank[rootA]!++
    }
  }

  const titleRoots = new Map<string, number>()
  const metadataRoots = new Map<string, number>()

  entries.forEach((entry, index) => {
    const titleKey = titleGroupKey(entry)
    const existingTitle = titleRoots.get(titleKey)
    if (existingTitle == null) {
      titleRoots.set(titleKey, index)
    } else {
      union(index, existingTitle)
    }

    if (entry.metadataMatchKey) {
      const existingMeta = metadataRoots.get(entry.metadataMatchKey)
      if (existingMeta == null) {
        metadataRoots.set(entry.metadataMatchKey, index)
      } else {
        union(index, existingMeta)
      }
    }
  })

  const grouped = new Map<number, EnrichedSearchResult[]>()
  for (let index = 0; index < entries.length; index++) {
    const root = find(index)
    const bucket = grouped.get(root) ?? []
    bucket.push(entries[index]!)
    grouped.set(root, bucket)
  }

  return [...grouped.values()].map((groupEntries) => {
    const lead = groupEntries.find(e => e.originalTitle)
      ?? groupEntries.find(e => e.metadataMatchKey)
      ?? groupEntries[0]!

    const sortedEntries = [...groupEntries].sort((a, b) => {
      if (query?.trim()) {
        const scoreDiff = scoreEntryRelevance(b, query) - scoreEntryRelevance(a, query)
        if (scoreDiff !== 0) return scoreDiff
      }
      const trustedA = TRUSTED_METADATA_SOURCES.has(a.sourceId) ? 0 : 1
      const trustedB = TRUSTED_METADATA_SOURCES.has(b.sourceId) ? 0 : 1
      if (trustedA !== trustedB) return trustedA - trustedB
      return a.sourceName.localeCompare(b.sourceName)
    })

    const author = lead.author
      ?? sortedEntries.find(e => e.author)?.author
      ?? null
    const startYear = lead.startYear
      ?? sortedEntries.find(e => e.startYear != null)?.startYear
      ?? null

    return {
      matchKey: lead.matchKey,
      metadataMatchKey: lead.metadataMatchKey ?? buildMetadataMatchKey(author, startYear),
      originalTitle: lead.originalTitle,
      originalLang: lead.originalLang,
      author,
      startYear,
      entries: sortedEntries
    }
  }).sort((a, b) => {
    if (query?.trim()) {
      return scoreGroupRelevance(b, query) - scoreGroupRelevance(a, query)
    }
    const titleA = a.originalTitle ?? a.entries[0]?.title ?? ''
    const titleB = b.originalTitle ?? b.entries[0]?.title ?? ''
    return titleA.localeCompare(titleB)
  })
}
