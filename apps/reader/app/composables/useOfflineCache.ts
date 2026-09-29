/**
 * useOfflineCache — offline chapter cache manager (auth-gated writes).
 *
 * Storage split:
 *  - Cache API (`skald-scan-pages-v2`): page image bodies (managed by SW).
 *  - IndexedDB (`skald-scan-offline`): chapter metadata for LRU + downloads UI.
 */

import { pageUrl } from '@skald-scan/shared'
import { useOnline } from '@vueuse/core'
import { dashboardApi } from '~/utils/dashboardApi'
import { pendingDownloadIds } from '~/utils/download-selection'
import {
  CACHE_NAME,
  dbClear,
  dbDelete,
  dbGet,
  dbGetAll,
  dbPut,
  type ChapterCacheMeta,
  type CachedMangaGroup,
  groupCachedChapters,
  MAX_CACHE_BYTES
} from '~/utils/offline-cache-db'
import { pageCacheKeysForChapter } from '~/utils/offline-cache-keys'

type MangaApiResponse = {
  manga: {
    id: string
    title: string
    coverUrl: string | null
  }
  chapters: Array<{
    id: string
    pagesCount: number
    title: string
    chapterNumber: number
    language: string
  }>
}

export type CacheChaptersProgress = {
  chapterId: string
  completed: number
  total: number
}

export function useOfflineCache() {
  const isOnline = useOnline()
  const { loggedIn } = useUserSession()
  const cachedChapterIds = ref<Set<string>>(new Set())

  onMounted(async () => {
    if (import.meta.client) {
      await refreshCachedChapters()
    }
  })

  function assertAuthForWrite(): boolean {
    return loggedIn.value
  }

  async function refreshCachedChapters(): Promise<void> {
    try {
      const metas = await dbGetAll()
      cachedChapterIds.value = new Set(metas.map(m => m.chapterId))
    } catch {
      // IndexedDB access failure is non-critical
    }
  }

  async function getCachedChapters(): Promise<string[]> {
    const metas = await dbGetAll()
    return metas.map(m => m.chapterId)
  }

  async function listCachedChapters(): Promise<ChapterCacheMeta[]> {
    return dbGetAll()
  }

  async function listCachedMangaGroups(): Promise<CachedMangaGroup[]> {
    const metas = await dbGetAll()
    return groupCachedChapters(metas)
  }

  async function getCachedChapter(mangaId: string, chapterId: string): Promise<ChapterCacheMeta | undefined> {
    const meta = await dbGet(chapterId)
    if (!meta || meta.mangaId !== mangaId) return undefined
    return meta
  }

  function isCached(mangaId: string, chapterId: string): boolean {
    return cachedChapterIds.value.has(chapterId)
  }

  async function getCache(): Promise<Cache | null> {
    if (!('caches' in window)) return null
    return caches.open(CACHE_NAME)
  }

  async function responseByteSize(response: Response): Promise<number> {
    const contentLength = response.headers.get('Content-Length')
    if (contentLength != null) {
      const parsed = Number(contentLength)
      if (Number.isFinite(parsed) && parsed >= 0) return parsed
    }
    try {
      const buffer = await response.clone().arrayBuffer()
      return buffer.byteLength
    } catch {
      try {
        const blob = await response.clone().blob()
        return blob.size
      } catch {
        return 0
      }
    }
  }

  async function loadMangaListing(mangaId: string): Promise<MangaApiResponse> {
    const mangaRes = await fetch(dashboardApi(`/manga/${mangaId}`))
    if (!mangaRes.ok) {
      throw new Error('Could not load chapter metadata')
    }
    return mangaRes.json() as Promise<MangaApiResponse>
  }

  async function cacheChapterFromListing(
    mangaId: string,
    chapterId: string,
    mangaData: MangaApiResponse
  ): Promise<void> {
    const cache = await getCache()
    if (!cache) {
      throw new Error('Offline storage is unavailable in this browser')
    }

    const chapter = mangaData.chapters.find(c => c.id === chapterId)
    if (!chapter) {
      throw new Error('Chapter not found')
    }

    const totalPages = chapter.pagesCount ?? 0
    if (totalPages === 0) {
      throw new Error('Chapter has no pages to download')
    }

    const oldMeta = await dbGet(chapterId)
    const pageUrls: string[] = []
    let totalSize = 0
    let cachedPages = 0

    for (let page = 1; page <= totalPages; page++) {
      const url = pageUrl({
        mangaId,
        chapterId,
        page,
        via: 'reader',
        w: 800
      })
      pageUrls.push(url)

      const existing = await cache.match(url)
      if (existing) {
        cachedPages += 1
        totalSize += await responseByteSize(existing)
        continue
      }

      const response = await fetch(url)
      if (!response.ok) continue

      await cache.put(url, response.clone())
      cachedPages += 1
      totalSize += await responseByteSize(response)
    }

    if (cachedPages !== totalPages) {
      await Promise.all(pageUrls.map(url => cache.delete(url)))
      throw new Error(`Only cached ${cachedPages} of ${totalPages} pages`)
    }

    if (oldMeta) {
      const keep = new Set(pageUrls)
      await Promise.all(
        oldMeta.pageUrls
          .filter(url => !keep.has(url))
          .map(url => cache.delete(url))
      )
    }

    const extraKeys = pageCacheKeysForChapter(
      (await cache.keys()).map(request => request.url),
      mangaId,
      chapterId
    ).filter(url => !pageUrls.includes(url))
    await Promise.all(extraKeys.map(url => cache.delete(url)))

    const meta: ChapterCacheMeta = {
      chapterId,
      mangaId,
      pageUrls,
      size: totalSize,
      cachedAt: Date.now(),
      mangaTitle: mangaData.manga.title,
      mangaCoverUrl: mangaData.manga.coverUrl,
      chapterTitle: chapter.title,
      chapterNumber: chapter.chapterNumber,
      pagesCount: totalPages,
      language: chapter.language
    }
    await dbPut(meta)
    await enforceSizeLimit()
    await refreshCachedChapters()
  }

  async function requireWritableCache(): Promise<Cache> {
    if (!assertAuthForWrite()) {
      throw new Error('Sign in required to save chapters offline')
    }
    const cache = await getCache()
    if (!cache) {
      throw new Error('Offline storage is unavailable in this browser')
    }
    return cache
  }

  async function cacheChapter(mangaId: string, chapterId: string): Promise<void> {
    await requireWritableCache()
    const mangaData = await loadMangaListing(mangaId)
    await cacheChapterFromListing(mangaId, chapterId, mangaData)
  }

  async function cacheChapters(
    mangaId: string,
    chapterIds: string[],
    onProgress?: (progress: CacheChaptersProgress) => void,
    signal?: AbortSignal
  ): Promise<{ saved: string[], failed: Array<{ chapterId: string, error: string }> }> {
    await requireWritableCache()

    const pending = pendingDownloadIds(chapterIds, cachedChapterIds.value)
    const saved: string[] = []
    const failed: Array<{ chapterId: string, error: string }> = []

    if (pending.length === 0) {
      return { saved, failed }
    }

    const mangaData = await loadMangaListing(mangaId)

    for (const [index, chapterId] of pending.entries()) {
      if (signal?.aborted) break
      onProgress?.({
        chapterId,
        completed: index,
        total: pending.length
      })
      try {
        await cacheChapterFromListing(mangaId, chapterId, mangaData)
        saved.push(chapterId)
      } catch (error) {
        failed.push({
          chapterId,
          error: error instanceof Error ? error.message : 'Download failed'
        })
      }
    }

    onProgress?.({
      chapterId: pending[pending.length - 1] ?? '',
      completed: pending.length,
      total: pending.length
    })

    return { saved, failed }
  }

  async function removeChapter(mangaId: string, chapterId: string): Promise<void> {
    if (!assertAuthForWrite()) return

    const cache = await getCache()
    const meta = await dbGet(chapterId)

    if (cache && meta) {
      await Promise.all(meta.pageUrls.map(url => cache.delete(url)))
    }

    await dbDelete(chapterId)
    await refreshCachedChapters()
  }

  async function getCacheSize(): Promise<number> {
    const metas = await dbGetAll()
    return metas.reduce((sum, m) => sum + m.size, 0)
  }

  async function clearCache(): Promise<void> {
    if (!assertAuthForWrite()) return

    const cache = await getCache()
    if (cache) {
      const keys = await cache.keys()
      await Promise.all(keys.map(k => cache.delete(k)))
    }
    await dbClear()
    cachedChapterIds.value = new Set()
  }

  async function enforceSizeLimit(): Promise<void> {
    const metas = await dbGetAll()
    let totalSize = metas.reduce((sum, m) => sum + m.size, 0)

    if (totalSize <= MAX_CACHE_BYTES) return

    const sorted = [...metas].sort((a, b) => a.cachedAt - b.cachedAt)
    const cache = await getCache()

    for (const meta of sorted) {
      if (totalSize <= MAX_CACHE_BYTES * 0.9) break

      if (cache) {
        await Promise.all(meta.pageUrls.map(url => cache.delete(url)))
      }
      await dbDelete(meta.chapterId)
      totalSize -= meta.size
    }
  }

  return {
    isOnline,
    cachedChapterIds,
    refreshCachedChapters,
    getCachedChapters,
    listCachedChapters,
    listCachedMangaGroups,
    getCachedChapter,
    cacheChapter,
    cacheChapters,
    isCached,
    removeChapter,
    getCacheSize,
    clearCache
  }
}
