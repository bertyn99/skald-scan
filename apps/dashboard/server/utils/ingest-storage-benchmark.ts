import { chapters } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'

import { fetchSourcePageImage } from './cover'
import {
  applyIngestStorageProfile,
  buildIngestBenchmarkR2Prefix,
  persistIngestStorageArtifacts,
  resolveIngestStorageProfiles,
  type IngestStorageProfileDef,
  type IngestStorageProfileResult
} from './ingest-storage-profile'
import { getSources } from './sources'
import type { DrizzleD1Database } from './drizzle'
import type { StorageBucketBinding } from './storage'

export type IngestBenchmarkSourceChapter = {
  label: string
  sourceId: string
  sourceChapterId: string
  pageLimit?: number
}

export type IngestBenchmarkPageSource
  = | { kind: 'url', url: string }
    | {
      kind: 'chapter-page'
      label: string
      pageNumber: number
      url: string
    }

export type IngestBenchmarkInput = {
  profiles?: string[]
  customProfiles?: IngestStorageProfileDef[]
  pageUrls?: string[]
  chapter?: {
    mangaId: string
    chapterId: string
    sourceId?: string
    pageLimit?: number
  }
  sourceChapters?: IngestBenchmarkSourceChapter[]
  persist?: boolean
}

export type IngestBenchmarkPageResult = {
  chapterLabel?: string
  pageNumber: number
  sourceUrl: string
  sourceBytes: number
  sourceContentType: string
  profiles: IngestStorageProfileResult[]
}

export type IngestBenchmarkSummaryProfile = {
  profileId: string
  label: string
  avgTotalBytes: number
  avgRatioVsCurrent: number | null
  savingsPercentVsCurrent: number | null
}

export type IngestBenchmarkResult = {
  runId: string
  persisted: boolean
  r2Prefix: string | null
  pages: IngestBenchmarkPageResult[]
  summary: {
    profiles: IngestBenchmarkSummaryProfile[]
  }
}

const MAX_URL_PAGES = 5
const DEFAULT_CHAPTER_PAGE_LIMIT = 3
const MAX_CHAPTER_PAGE_LIMIT = 10

export async function runIngestStorageBenchmark(
  input: IngestBenchmarkInput,
  deps: {
    db?: DrizzleD1Database
    storage?: StorageBucketBinding
  } = {}
): Promise<IngestBenchmarkResult> {
  const runId = crypto.randomUUID()
  const profiles = [
    ...resolveIngestStorageProfiles(input.profiles),
    ...(input.customProfiles ?? [])
  ]
  const pageSources = await resolveBenchmarkPageSources(input, deps.db)
  const pages: IngestBenchmarkPageResult[] = []

  for (const [index, source] of pageSources.entries()) {
    const pageNumber = source.kind === 'chapter-page' ? source.pageNumber : index + 1
    const { buffer, contentType } = await fetchSourcePageImage(source.url)
    const pageLabel = `page-${String(pageNumber).padStart(3, '0')}`
    const profileResults: IngestStorageProfileResult[] = []

    for (const profile of profiles) {
      let result = await applyIngestStorageProfile(buffer, contentType, profile)
      if (input.persist) {
        if (!deps.storage) {
          throw new Error('STORAGE binding is required when persist=true')
        }
        const prefix = buildIngestBenchmarkR2Prefix(runId, profile.id, pageLabel)
        result = await persistIngestStorageArtifacts(deps.storage, prefix, result)
      }
      profileResults.push(result)
    }

    pages.push({
      chapterLabel: source.kind === 'chapter-page' ? source.label : undefined,
      pageNumber,
      sourceUrl: source.url,
      sourceBytes: buffer.byteLength,
      sourceContentType: contentType,
      profiles: profileResults
    })
  }

  return {
    runId,
    persisted: input.persist === true,
    r2Prefix: input.persist ? `temp/ingest-benchmark/${runId}` : null,
    pages,
    summary: {
      profiles: summarizeProfiles(pages, profiles)
    }
  }
}

async function resolveBenchmarkPageSources(
  input: IngestBenchmarkInput,
  db?: DrizzleD1Database
): Promise<IngestBenchmarkPageSource[]> {
  const urlCount = input.pageUrls?.length ?? 0
  const hasChapter = Boolean(input.chapter)
  const sourceChapterCount = input.sourceChapters?.length ?? 0
  const modeCount = [urlCount > 0, hasChapter, sourceChapterCount > 0].filter(Boolean).length

  if (modeCount !== 1) {
    throw new Error('Provide exactly one of pageUrls, chapter, or sourceChapters')
  }

  if (urlCount > 0) {
    if (urlCount > MAX_URL_PAGES) {
      throw new Error(`pageUrls supports at most ${MAX_URL_PAGES} entries`)
    }
    return input.pageUrls!.map(url => ({ kind: 'url', url }))
  }

  if (sourceChapterCount > 0) {
    if (sourceChapterCount > 8) {
      throw new Error('sourceChapters supports at most 8 entries')
    }

    const sources: IngestBenchmarkPageSource[] = []
    for (const chapter of input.sourceChapters!) {
      const pageLimit = Math.min(
        Math.max(chapter.pageLimit ?? DEFAULT_CHAPTER_PAGE_LIMIT, 1),
        MAX_CHAPTER_PAGE_LIMIT
      )
      const pagesData = await getSources().pages(chapter.sourceId, chapter.sourceChapterId)
      if (pagesData.length === 0) {
        throw new Error(`Source returned no pages for ${chapter.label}`)
      }

      for (const [index, page] of pagesData.slice(0, pageLimit).entries()) {
        sources.push({
          kind: 'chapter-page',
          label: chapter.label,
          pageNumber: index + 1,
          url: page.url
        })
      }
    }
    return sources
  }

  if (!db) {
    throw new Error('DB binding is required when benchmarking a chapter')
  }

  const chapter = input.chapter!
  const row = await db.select({
    sourceId: chapters.sourceId,
    sourceChapterId: chapters.sourceChapterId
  })
    .from(chapters)
    .where(and(
      eq(chapters.id, chapter.chapterId),
      eq(chapters.mangaId, chapter.mangaId)
    ))
    .get()

  if (!row) {
    throw new Error('Chapter not found')
  }

  const sourceId = chapter.sourceId ?? row.sourceId
  const sourceChapterId = row.sourceChapterId
  if (!sourceChapterId) {
    throw new Error('Chapter has no sourceChapterId — sync chapters before benchmarking')
  }

  const pageLimit = Math.min(
    Math.max(chapter.pageLimit ?? DEFAULT_CHAPTER_PAGE_LIMIT, 1),
    MAX_CHAPTER_PAGE_LIMIT
  )
  const pagesData = await getSources().pages(sourceId, sourceChapterId)
  if (pagesData.length === 0) {
    throw new Error('Source returned no pages for this chapter')
  }

  return pagesData.slice(0, pageLimit).map((page, index) => ({
    kind: 'chapter-page' as const,
    label: `${chapter.mangaId}/${chapter.chapterId}`,
    pageNumber: index + 1,
    url: page.url
  }))
}

function summarizeProfiles(
  pages: IngestBenchmarkPageResult[],
  profiles: IngestStorageProfileDef[]
): IngestBenchmarkSummaryProfile[] {
  if (pages.length === 0) {
    return []
  }

  const currentProfile = profiles.find(profile => profile.id === 'current')

  return profiles.map((profile) => {
    const totals = pages.map((page) => {
      const match = page.profiles.find(result => result.profileId === profile.id)
      return match?.totalBytes ?? 0
    })
    const avgTotalBytes = Math.round(
      totals.reduce((sum, value) => sum + value, 0) / totals.length
    )

    let avgRatioVsCurrent: number | null = null
    let savingsPercentVsCurrent: number | null = null

    if (currentProfile && profile.id !== currentProfile.id) {
      const currentTotals = pages.map((page) => {
        const match = page.profiles.find(result => result.profileId === currentProfile.id)
        return match?.totalBytes ?? 0
      })
      const avgCurrentBytes = currentTotals.reduce((sum, value) => sum + value, 0) / currentTotals.length
      if (avgCurrentBytes > 0) {
        avgRatioVsCurrent = Number((avgTotalBytes / avgCurrentBytes).toFixed(3))
        savingsPercentVsCurrent = Number((((avgCurrentBytes - avgTotalBytes) / avgCurrentBytes) * 100).toFixed(1))
      }
    }

    return {
      profileId: profile.id,
      label: profile.label,
      avgTotalBytes,
      avgRatioVsCurrent,
      savingsPercentVsCurrent
    }
  })
}
