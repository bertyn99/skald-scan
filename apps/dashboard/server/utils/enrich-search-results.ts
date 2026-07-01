import type { MangaSource, SourceSearchResult } from '@skald-scan/sources'
import { buildMetadataMatchKey, normalizeMatchKey, pickOriginalTitle } from '@skald-scan/shared'

const DETAIL_TIMEOUT_MS = 4_000
const CHAPTER_TIMEOUT_MS = 3_000
const ENRICH_CONCURRENCY = 4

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
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Enrichment timeout')), ms)
    )
  ])
}

function isEnrichmentComplete(result: EnrichedSearchResult): boolean {
  return result.availableLocales.length > 0
    && result.chapterCount != null
    && result.author != null
    && result.startYear != null
}

async function enrichWithDetail(
  source: MangaSource,
  result: EnrichedSearchResult
): Promise<EnrichedSearchResult> {
  if (isEnrichmentComplete(result)) {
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

    if (enriched.chapterCount == null) {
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

export async function enrichSearchBatch(
  source: MangaSource,
  results: SourceSearchResult[]
): Promise<EnrichedSearchResult[]> {
  const preliminary = results.map(r =>
    enrichFromLocaleTitles(r, source.id, source.name)
  )

  const needsDetail = preliminary.filter(r => !isEnrichmentComplete(r))
  if (needsDetail.length === 0) {
    return preliminary
  }

  const detailByKey = new Map<string, EnrichedSearchResult>()
  const enrichedNeedsDetail = await mapWithConcurrency(
    needsDetail,
    ENRICH_CONCURRENCY,
    r => enrichWithDetail(source, r)
  )
  for (const entry of enrichedNeedsDetail) {
    detailByKey.set(`${entry.sourceId}:${entry.id}`, entry)
  }

  return preliminary.map((r) => {
    const key = `${r.sourceId}:${r.id}`
    return detailByKey.get(key) ?? r
  })
}

export function groupSearchResults(entries: EnrichedSearchResult[]): MangaSearchGroup[] {
  if (entries.length === 0) return []

  const parent = entries.map((_, index) => index)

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
    if (rootA !== rootB) {
      parent[rootB] = rootA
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

    return {
      matchKey: lead.matchKey,
      metadataMatchKey: lead.metadataMatchKey,
      originalTitle: lead.originalTitle,
      originalLang: lead.originalLang,
      author: lead.author,
      startYear: lead.startYear,
      entries: groupEntries
    }
  }).sort((a, b) => {
    const titleA = a.originalTitle ?? a.entries[0]?.title ?? ''
    const titleB = b.originalTitle ?? b.entries[0]?.title ?? ''
    return titleA.localeCompare(titleB)
  })
}
