/**
 * useOfflineCache — offline chapter cache manager.
 *
 * Storage split:
 *  - Cache API (`skald-scan-pages-v2`): page image bodies (managed by SW).
 *  - IndexedDB (`skald-scan-offline`): chapter metadata for LRU tracking.
 *
 * Public API:
 *  - isOnline: Ref<boolean> — reactive online status.
 *  - getCachedChapters(): Promise<string[]> — list cached chapter IDs.
 *  - cacheChapter(mangaId, chapterId): Promise<void> — fetch + cache all pages.
 *  - isCached(mangaId, chapterId): boolean — synchronous cache check.
 *  - getCacheSize(): Promise<number> — approximate cache size in bytes.
 *  - removeChapter(mangaId, chapterId): Promise<void> — evict a chapter.
 *  - clearCache(): Promise<void> — wipe everything.
 *
 * Limits: 500 MB — when exceeded, oldest chapters (by cachedAt) are evicted.
 */

const CACHE_NAME = 'skald-scan-pages-v2'
const DB_NAME = 'skald-scan-offline'
const DB_STORE = 'chapters'
const DB_VERSION = 1
const MAX_CACHE_BYTES = 500 * 1024 * 1024 // 500 MB

type ChapterCacheMeta = {
  chapterId: string
  mangaId: string
  pageUrls: string[]
  size: number
  cachedAt: number
}

export function useOfflineCache() {
  const isOnline = ref(true)
  const cachedChapterIds = ref<Set<string>>(new Set())

  let onlineHandler: (() => void) | null = null
  let offlineHandler: (() => void) | null = null

  onMounted(async () => {
    if (import.meta.client) {
      isOnline.value = navigator.onLine
      onlineHandler = () => { isOnline.value = true }
      offlineHandler = () => { isOnline.value = false }
      window.addEventListener('online', onlineHandler)
      window.addEventListener('offline', offlineHandler)

      await registerServiceWorker()
      await refreshCachedChapters()
    }
  })

  onUnmounted(() => {
    if (onlineHandler) window.removeEventListener('online', onlineHandler)
    if (offlineHandler) window.removeEventListener('offline', offlineHandler)
  })

  // --- Service Worker registration ---

  async function registerServiceWorker(): Promise<void> {
    if (!('serviceWorker' in navigator)) return

    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing
        if (!newWorker) return
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'activated') {
            refreshCachedChapters()
          }
        })
      })
    } catch {
      // SW registration failure is non-critical
    }
  }

  // --- IndexedDB helpers ---

  function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(DB_STORE)) {
          const store = db.createObjectStore(DB_STORE, { keyPath: 'chapterId' })
          store.createIndex('cachedAt', 'cachedAt', { unique: false })
          store.createIndex('mangaId', 'mangaId', { unique: false })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  async function dbPut(meta: ChapterCacheMeta): Promise<void> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite')
      tx.objectStore(DB_STORE).put(meta)
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => { db.close(); reject(tx.error) }
    })
  }

  async function dbGet(chapterId: string): Promise<ChapterCacheMeta | undefined> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly')
      const req = tx.objectStore(DB_STORE).get(chapterId)
      req.onsuccess = () => { db.close(); resolve(req.result ?? undefined) }
      req.onerror = () => { db.close(); reject(req.error) }
    })
  }

  async function dbDelete(chapterId: string): Promise<void> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite')
      tx.objectStore(DB_STORE).delete(chapterId)
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => { db.close(); reject(tx.error) }
    })
  }

  async function dbGetAll(): Promise<ChapterCacheMeta[]> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly')
      const req = tx.objectStore(DB_STORE).getAll()
      req.onsuccess = () => { db.close(); resolve(req.result ?? []) }
      req.onerror = () => { db.close(); reject(req.error) }
    })
  }

  async function dbClear(): Promise<void> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite')
      tx.objectStore(DB_STORE).clear()
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => { db.close(); reject(tx.error) }
    })
  }

  // --- Cache API helpers ---

  async function getCache(): Promise<Cache | null> {
    if (!('caches' in window)) return null
    return caches.open(CACHE_NAME)
  }

  // --- Public API ---

  /**
   * Refresh the reactive set of cached chapter IDs from IndexedDB.
   */
  async function refreshCachedChapters(): Promise<void> {
    try {
      const metas = await dbGetAll()
      cachedChapterIds.value = new Set(metas.map(m => m.chapterId))
    } catch {
      // IndexedDB access failure is non-critical
    }
  }

  /**
   * Returns all cached chapter IDs.
   */
  async function getCachedChapters(): Promise<string[]> {
    const metas = await dbGetAll()
    return metas.map(m => m.chapterId)
  }

  /**
   * Synchronous check: is this chapter cached?
   */
  function isCached(mangaId: string, chapterId: string): boolean {
    return cachedChapterIds.value.has(chapterId)
  }

  /**
   * Fetch and cache all pages for a chapter.
   * Stores page image responses in Cache API and metadata in IndexedDB.
   */
  async function cacheChapter(mangaId: string, chapterId: string): Promise<void> {
    const cache = await getCache()
    if (!cache) return

    // Clean up old URL pattern entries (pre-standardization)
    const oldKeys = await cache.keys()
    await Promise.all(
      oldKeys
        .filter(k => k.url.includes('/api/proxy/manga/') && k.url.includes('/pages/'))
        .map(k => cache.delete(k))
    )
    // Fetch manga detail to get page count
    const mangaRes = await fetch(`/api/proxy/manga/${mangaId}`)
    if (!mangaRes.ok) return

    const mangaData = await mangaRes.json() as {
      chapters: Array<{ id: string, pagesCount: number }>
    }
    const chapter = mangaData.chapters.find(c => c.id === chapterId)
    if (!chapter) return

    const totalPages = chapter.pagesCount ?? 0
    if (totalPages === 0) return

    // Cache each page image
    const pageUrls: string[] = []
    let totalSize = 0

    for (let page = 1; page <= totalPages; page++) {
      const url = `/api/pages/${mangaId}/${chapterId}/${page}?w=800`
      pageUrls.push(url)

      // Only fetch if not already cached
      const existing = await cache.match(url)
      if (existing) {
        totalSize += Number(existing.headers.get('Content-Length') ?? 0)
        continue
      }

      const response = await fetch(url)
      if (!response.ok) continue

      await cache.put(url, response.clone())
      totalSize += Number(response.headers.get('Content-Length') ?? 0)
    }

    // Store metadata
    const meta: ChapterCacheMeta = {
      chapterId,
      mangaId,
      pageUrls,
      size: totalSize,
      cachedAt: Date.now()
    }
    await dbPut(meta)

    // Enforce size limit with LRU eviction
    await enforceSizeLimit()

    await refreshCachedChapters()
  }

  /**
   * Remove a chapter from cache (Cache API + IndexedDB).
   */
  async function removeChapter(mangaId: string, chapterId: string): Promise<void> {
    const cache = await getCache()
    const meta = await dbGet(chapterId)

    if (cache && meta) {
      await Promise.all(meta.pageUrls.map(url => cache.delete(url)))
    }

    await dbDelete(chapterId)
    await refreshCachedChapters()
  }

  /**
   * Approximate cache size in bytes (sum of all chapter metadata sizes).
   */
  async function getCacheSize(): Promise<number> {
    const metas = await dbGetAll()
    return metas.reduce((sum, m) => sum + m.size, 0)
  }

  /**
   * Clear all cached chapters.
   */
  async function clearCache(): Promise<void> {
    const cache = await getCache()
    if (cache) {
      const keys = await cache.keys()
      await Promise.all(keys.map(k => cache.delete(k)))
    }
    await dbClear()
    cachedChapterIds.value = new Set()
  }

  // --- LRU eviction ---

  /**
   * When total cache exceeds MAX_CACHE_BYTES, delete oldest chapters
   * (by cachedAt timestamp) until under the limit.
   */
  async function enforceSizeLimit(): Promise<void> {
    const metas = await dbGetAll()
    let totalSize = metas.reduce((sum, m) => sum + m.size, 0)

    if (totalSize <= MAX_CACHE_BYTES) return

    // Sort oldest first
    const sorted = [...metas].sort((a, b) => a.cachedAt - b.cachedAt)
    const cache = await getCache()

    for (const meta of sorted) {
      if (totalSize <= MAX_CACHE_BYTES * 0.9) break // stop at 90% of limit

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
    cacheChapter,
    isCached,
    removeChapter,
    getCacheSize,
    clearCache
  }
}
