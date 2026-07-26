export const CACHE_NAME = 'skald-scan-pages-v2'
export const DB_NAME = 'skald-scan-offline'
export const DB_STORE = 'chapters'
export const DB_VERSION = 2
export const MAX_CACHE_BYTES = 500 * 1024 * 1024

export type ChapterCacheMeta = {
  chapterId: string
  mangaId: string
  pageUrls: string[]
  size: number
  cachedAt: number
  mangaTitle?: string
  mangaCoverUrl?: string | null
  chapterTitle?: string
  chapterNumber?: number
  pagesCount?: number
  language?: string
}

export type CachedMangaGroup = {
  mangaId: string
  mangaTitle: string
  mangaCoverUrl: string | null
  chapters: ChapterCacheMeta[]
  totalSize: number
}

export function groupCachedChapters(metas: ChapterCacheMeta[]): CachedMangaGroup[] {
  const byManga = new Map<string, CachedMangaGroup>()

  for (const meta of metas) {
    const existing = byManga.get(meta.mangaId)
    if (existing) {
      existing.chapters.push(meta)
      existing.totalSize += meta.size
      continue
    }

    byManga.set(meta.mangaId, {
      mangaId: meta.mangaId,
      mangaTitle: meta.mangaTitle ?? 'Unknown manga',
      mangaCoverUrl: meta.mangaCoverUrl ?? null,
      chapters: [meta],
      totalSize: meta.size
    })
  }

  return [...byManga.values()]
    .map(group => ({
      ...group,
      chapters: [...group.chapters].sort((a, b) => (a.chapterNumber ?? 0) - (b.chapterNumber ?? 0))
    }))
    .sort((a, b) => {
      const aLatest = Math.max(...a.chapters.map(c => c.cachedAt))
      const bLatest = Math.max(...b.chapters.map(c => c.cachedAt))
      return bLatest - aLatest
    })
}

export function formatCacheSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function openOfflineDB(): Promise<IDBDatabase> {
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

export async function dbPut(meta: ChapterCacheMeta): Promise<void> {
  const db = await openOfflineDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite')
    tx.objectStore(DB_STORE).put(meta)
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => { db.close(); reject(tx.error) }
  })
}

export async function dbGet(chapterId: string): Promise<ChapterCacheMeta | undefined> {
  const db = await openOfflineDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly')
    const req = tx.objectStore(DB_STORE).get(chapterId)
    req.onsuccess = () => { db.close(); resolve(req.result ?? undefined) }
    req.onerror = () => { db.close(); reject(req.error) }
  })
}

export async function dbDelete(chapterId: string): Promise<void> {
  const db = await openOfflineDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite')
    tx.objectStore(DB_STORE).delete(chapterId)
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => { db.close(); reject(tx.error) }
  })
}

export async function dbGetAll(): Promise<ChapterCacheMeta[]> {
  const db = await openOfflineDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly')
    const req = tx.objectStore(DB_STORE).getAll()
    req.onsuccess = () => { db.close(); resolve(req.result ?? []) }
    req.onerror = () => { db.close(); reject(req.error) }
  })
}

export async function dbClear(): Promise<void> {
  const db = await openOfflineDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite')
    tx.objectStore(DB_STORE).clear()
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => { db.close(); reject(tx.error) }
  })
}
