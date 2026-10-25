import { chunkArray, numericRangeWindows, SYNC_RANGE_MAX_CHAPTERS } from './sync-range-chunks'

export { SYNC_RANGE_MAX_CHAPTERS }

export const FALLBACK_POLL_INTERVAL_MS = 2000
export const IMPORT_POLL_INTERVAL_MS = 2000
export const IMPORT_POLL_MAX_ATTEMPTS = 120

export type MangaOpsMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type MangaOpsRequestOptions = {
  method?: MangaOpsMethod
  body?: unknown
  query?: Record<string, unknown>
  timeout?: number
  headers?: Record<string, string>
}

export type MangaOpsTransport = {
  request: <T>(path: string, opts?: MangaOpsRequestOptions) => Promise<T>
  sleep?: (ms: number) => Promise<void>
}

export type FallbackJobStatus = 'queued' | 'processing' | 'completed' | 'failed'

export type FallbackCandidate = {
  sourceId: string
  sourceName: string
  sourceMangaId: string
  title: string
  description: string | null
  descriptionSource: 'search' | 'detail' | 'missing'
  coverUrl: string | null
  chapterCount: number | null
  score: number
  titleScore: number
  descriptionScore: number
  tier: 'high' | 'mid' | 'low'
  reason: string
}

export type FallbackSnapshot = {
  status: FallbackJobStatus
  autoLinked: FallbackCandidate[]
  candidates: FallbackCandidate[]
  libraryDescription: string | null
  error?: string
}

export type SyncRangeSkipped = {
  chapterNumber: number
  sourceChapterId: string
  reason: string
}

export type SyncRangeChapter = {
  id: string
  chapterNumber: number
  sourceId: string
  action: 'updated' | 'created' | 'replaced'
  cancelledJobs?: string[]
  error?: string
}

export type SyncRangeResult = {
  queued: number
  admitted: number
  chapters: SyncRangeChapter[]
  skipped: SyncRangeSkipped[]
}

export type ChapterProgressItem = {
  id: string
  chapterNumber: number
  status: string
  pagesCount: number | null
  language: string | null
}

export type SyncRangeInput
  = { sourceId: string, chapterIds: string[], language?: string }
    | { sourceId: string, fromChapter: number, toChapter: number, language?: string }

export type MangaMetadataInput = {
  title: string
  author: string
  artist: string
  description: string
  tags: string
  status: string
}

export type SourcePatch = {
  syncPriority?: number
  autoSyncEnabled?: boolean
}

export type ImportListingInput = {
  sourceId: string
  sourceMangaId: string
  title: string
  coverUrl: string | null
  status: string | null
  languages?: string[]
}

export type ImportJobStatus = {
  status: 'queued' | 'processing' | 'completed' | 'failed'
  mangaId?: string
  error?: string
  progress?: { chapters: number, pages: number }
}

export type PollControl = {
  intervalMs?: number
  shouldContinue?: () => boolean
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function emptySyncRangeResult(): SyncRangeResult {
  return { queued: 0, admitted: 0, chapters: [], skipped: [] }
}

function mergeSyncRangeResults(parts: readonly SyncRangeResult[]): SyncRangeResult {
  if (parts.length === 0) {
    return emptySyncRangeResult()
  }
  if (parts.length === 1) {
    return parts[0] ?? emptySyncRangeResult()
  }
  return {
    queued: parts.reduce((sum, part) => sum + part.queued, 0),
    admitted: parts.reduce((sum, part) => sum + part.admitted, 0),
    chapters: parts.flatMap(part => part.chapters),
    skipped: parts.flatMap(part => part.skipped)
  }
}

function syncRangeBatches(input: SyncRangeInput): SyncRangeInput[] {
  if ('chapterIds' in input) {
    return chunkArray(input.chapterIds).map(chapterIds => ({
      sourceId: input.sourceId,
      chapterIds,
      ...(input.language ? { language: input.language } : {})
    }))
  }

  const span = input.toChapter - input.fromChapter + 1
  if (span <= SYNC_RANGE_MAX_CHAPTERS) {
    return [input]
  }

  return numericRangeWindows(input.fromChapter, input.toChapter).map(window => ({
    sourceId: input.sourceId,
    fromChapter: window.fromChapter,
    toChapter: window.toChapter,
    ...(input.language ? { language: input.language } : {})
  }))
}

function fallbackInFlight(status: FallbackJobStatus): boolean {
  switch (status) {
    case 'queued':
    case 'processing':
      return true
    case 'completed':
    case 'failed':
      return false
    default: {
      const _exhaustive: never = status
      throw new Error(`Unhandled fallback status: ${String(_exhaustive)}`)
    }
  }
}

function importInFlight(status: ImportJobStatus['status']): boolean {
  switch (status) {
    case 'queued':
    case 'processing':
      return true
    case 'completed':
    case 'failed':
      return false
    default: {
      const _exhaustive: never = status
      throw new Error(`Unhandled import status: ${String(_exhaustive)}`)
    }
  }
}

function tagsToJson(tags: string): string | null {
  const parsed = tags.split(',').map(tag => tag.trim()).filter(Boolean)
  return parsed.length > 0 ? JSON.stringify(parsed) : null
}

export function createMangaOps(transport: MangaOpsTransport) {
  const sleep = transport.sleep ?? defaultSleep

  async function getFallback(mangaId: string, jobId: string): Promise<FallbackSnapshot> {
    return transport.request<FallbackSnapshot>(
      `/api/manga/${mangaId}/fallback-candidates`,
      { query: { jobId } }
    )
  }

  function startFallback(mangaId: string) {
    return transport.request<{ jobId: string }>(`/api/manga/${mangaId}/fallback`, {
      method: 'POST'
    })
  }

  async function getImportStatus(jobId: string): Promise<ImportJobStatus> {
    return transport.request<ImportJobStatus>(`/api/import/status/${jobId}`)
  }

  return {
    sync(mangaId: string) {
      return transport.request(`/api/manga/${mangaId}/sync`, { method: 'POST' })
    },

    syncSource(mangaId: string, sourceRowId: string) {
      return transport.request(`/api/manga/${mangaId}/sources/${sourceRowId}/sync`, {
        method: 'POST'
      })
    },

    patchSource(mangaId: string, sourceRowId: string, patch: SourcePatch) {
      return transport.request(`/api/manga/${mangaId}/sources/${sourceRowId}`, {
        method: 'PUT',
        body: patch
      })
    },

    linkSource(mangaId: string, sourceId: string, sourceMangaId: string) {
      return transport.request(`/api/manga/${mangaId}/sources/link`, {
        method: 'POST',
        body: { sourceId, sourceMangaId }
      })
    },

    pruneDuplicates(mangaId: string) {
      return transport.request<{ pruned: number, titlesNormalized?: number }>(
        `/api/manga/${mangaId}/prune-duplicate-chapters`,
        { method: 'POST' }
      )
    },

    async syncRange(mangaId: string, input: SyncRangeInput): Promise<SyncRangeResult> {
      const batches = syncRangeBatches(input)
      const parts: SyncRangeResult[] = []
      for (const body of batches) {
        parts.push(await transport.request<SyncRangeResult>(`/api/manga/${mangaId}/sync-range`, {
          method: 'POST',
          body
        }))
      }
      return mergeSyncRangeResults(parts)
    },

    getChapterProgress(mangaId: string, chapterIds: string[]) {
      return transport.request<{ items: ChapterProgressItem[] }>(
        `/api/manga/${mangaId}/chapter-progress`,
        { query: { ids: chapterIds.join(',') } }
      )
    },

    updateLanguages(mangaId: string, languages: string[]) {
      return transport.request(`/api/manga/${mangaId}/languages`, {
        method: 'PUT',
        body: { languages }
      })
    },

    updateMetadata(mangaId: string, input: MangaMetadataInput) {
      return transport.request(`/api/manga/${mangaId}`, {
        method: 'PUT',
        body: {
          title: input.title.trim(),
          author: input.author.trim() || null,
          artist: input.artist.trim() || null,
          description: input.description.trim() || null,
          tags: tagsToJson(input.tags),
          status: input.status
        }
      })
    },

    deleteManga(mangaId: string) {
      return transport.request(`/api/manga/${mangaId}`, { method: 'DELETE' })
    },

    startFallback,

    getFallback,

    async runFallback(
      mangaId: string,
      options: PollControl & { onSnapshot?: (snapshot: FallbackSnapshot) => void } = {}
    ): Promise<FallbackSnapshot> {
      const { jobId } = await startFallback(mangaId)
      const intervalMs = options.intervalMs ?? FALLBACK_POLL_INTERVAL_MS

      let snapshot = await getFallback(mangaId, jobId)
      options.onSnapshot?.(snapshot)

      while (fallbackInFlight(snapshot.status)) {
        if (options.shouldContinue && !options.shouldContinue()) {
          return snapshot
        }
        await sleep(intervalMs)
        if (options.shouldContinue && !options.shouldContinue()) {
          return snapshot
        }
        snapshot = await getFallback(mangaId, jobId)
        options.onSnapshot?.(snapshot)
      }

      return snapshot
    },

    getImportStatus,

    searchSources<T>(query: string) {
      return transport.request<T>('/api/sources/search', {
        query: { q: query },
        timeout: 45_000
      })
    },

    importFromSource<T>(input: ImportListingInput) {
      return transport.request<T>('/api/sources/import', {
        method: 'POST',
        body: {
          sourceId: input.sourceId,
          sourceMangaId: input.sourceMangaId,
          title: input.title,
          coverUrl: input.coverUrl,
          status: input.status,
          ...(input.languages && input.languages.length > 0
            ? { languages: input.languages }
            : {})
        }
      })
    },

    async waitForImport(
      jobId: string,
      options: PollControl & {
        maxAttempts?: number
        onSnapshot?: (snapshot: ImportJobStatus) => void
      } = {}
    ): Promise<{ snapshot: ImportJobStatus | null, timedOut: boolean }> {
      const intervalMs = options.intervalMs ?? IMPORT_POLL_INTERVAL_MS
      const maxAttempts = options.maxAttempts ?? IMPORT_POLL_MAX_ATTEMPTS
      let snapshot: ImportJobStatus | null = null

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await sleep(intervalMs)
        if (options.shouldContinue && !options.shouldContinue()) {
          return { snapshot, timedOut: false }
        }
        snapshot = await getImportStatus(jobId)
        options.onSnapshot?.(snapshot)
        if (!importInFlight(snapshot.status)) {
          return { snapshot, timedOut: false }
        }
      }

      return { snapshot, timedOut: true }
    },

    cancelJob(jobId: string) {
      return transport.request<{ chapterReleased: boolean }>(
        `/api/admin/jobs/${jobId}/cancel`,
        { method: 'POST' }
      )
    }
  }
}

export type MangaOps = ReturnType<typeof createMangaOps>
