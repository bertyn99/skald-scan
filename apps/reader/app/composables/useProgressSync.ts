import { dashboardApi } from '~/utils/dashboardApi'

interface ProgressConflictData {
  chapterId: string
  lastPageRead: number
  scrollPosition: number | null
  deviceLabel: string | null
  updatedAt: string
}

/**
 * Cross-device reading progress sync with conflict detection.
 *
 * - Authenticated users: debounced PUT to dashboard, server-supplied
 *   `updatedAt` is used as the canonical timestamp. 409 responses
 *   surface server-side conflict data via `useState('progress-conflict')`
 *   for the ConflictBanner to render an override prompt.
 * - Guests: localStorage fallback so progress survives reloads without
 *   an account. No server calls are made.
 */
export function useProgressSync(mangaId: () => string, chapterId: () => string, totalPages: () => number) {
  const { authedFetch } = useAuthedFetch()
  const { requireMember } = useMemberAccess()
  let lastSyncedPage = 0
  let pendingPage: number | null = null
  let pendingScroll: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastUpdatedAt: number | null = null

  // Conflict state — ConflictBanner reads this to show the override prompt
  const conflictData = useState<ProgressConflictData | null>('progress-conflict', () => null)

  function guestKey(mId: string, cId: string) {
    return `skald-progress:${mId}:${cId}`
  }

  function seedSyncedPage(page: number) {
    lastSyncedPage = page
  }

  function onPageChange(page: number, scrollPosition: number | null = null) {
    pendingPage = page
    pendingScroll = scrollPosition
    if (page === lastSyncedPage) return
    lastSyncedPage = page

    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void sync(page, scrollPosition)
    }, 500)
  }

  async function sync(page: number, scrollPosition: number | null = null) {
    const mId = mangaId()
    const cId = chapterId()
    const total = totalPages()
    if (!mId || !cId || total === 0) return

    const read = page >= Math.ceil(total * 0.9)
    const updatedAtMs = lastUpdatedAt ?? Date.now()

    // Guest mode — localStorage fallback
    if (!requireMember()) {
      try {
        localStorage.setItem(guestKey(mId, cId), JSON.stringify({
          mangaId: mId,
          chapterId: cId,
          lastPageRead: page,
          read,
          scrollPosition,
          updatedAt: updatedAtMs
        }))
        lastUpdatedAt = updatedAtMs
      } catch {
        // localStorage full or unavailable — silent fail
      }
      return
    }

    // B4: deviceLabel must be computed inside sync() — navigator is not
    // available during SSR. This function runs client-side only (via
    // setTimeout callback from onPageChange).
    const deviceLabel = typeof navigator !== 'undefined'
      ? (navigator.platform || 'unknown')
      : 'unknown'

    try {
      const response = await authedFetch<{ success: boolean, updatedAt: string | number }>(
        dashboardApi('/reading-progress'),
        {
          method: 'PUT',
          body: {
            mangaId: mId,
            chapterId: cId,
            lastPageRead: page,
            read,
            scrollPosition,
            deviceLabel,
            updatedAt: updatedAtMs
          }
        }
      )
      lastUpdatedAt = response.updatedAt
        ? new Date(response.updatedAt).getTime()
        : Date.now()
    } catch (err: unknown) {
      // 409 conflict — server has newer progress for this chapter.
      // Surface the server's data so ConflictBanner can prompt the user.
      const fetchErr = err as {
        data?: {
          statusCode?: number
          data?: ProgressConflictData
        }
      }
      if (fetchErr.data?.statusCode === 409 && fetchErr.data.data) {
        conflictData.value = fetchErr.data.data
      }
      // Reset lastSyncedPage so the next onPageChange for the same page retries
      lastSyncedPage = 0
    }
  }

  async function flush() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (pendingPage == null) return
    const page = pendingPage
    const scroll = pendingScroll
    pendingPage = null
    pendingScroll = null
    await sync(page, scroll)
  }

  async function restoreProgress(): Promise<{
    lastPageRead: number
    scrollPosition: number | null
  } | null> {
    const mId = mangaId()
    const cId = chapterId()
    if (!mId || !cId) return null

    // Clear any stale conflict from a previous chapter
    conflictData.value = null

    // Guest mode — restore from localStorage
    if (!requireMember()) {
      try {
        const stored = localStorage.getItem(guestKey(mId, cId))
        if (stored) {
          const data = JSON.parse(stored) as {
            lastPageRead: number
            scrollPosition: number | null
            updatedAt?: number | string
          }
          if (typeof data.lastPageRead === 'number') {
            if (data.updatedAt != null) {
              const ts = new Date(data.updatedAt).getTime()
              if (Number.isFinite(ts)) lastUpdatedAt = ts
            }
            seedSyncedPage(data.lastPageRead)
            return {
              lastPageRead: data.lastPageRead,
              scrollPosition: data.scrollPosition ?? null
            }
          }
        }
      } catch {
        // localStorage unavailable or corrupt data
      }
      return null
    }

    // Authenticated — fetch from server
    try {
      const data = await authedFetch<{
        progress: Array<{
          lastPageRead: number
          scrollPosition: number | null
          updatedAt?: string | Date | number | null
        }>
      }>(
        dashboardApi(`/reading-progress/${encodeURIComponent(mId)}?chapterId=${encodeURIComponent(cId)}`),
        { method: 'GET' }
      )
      if (data.progress && data.progress.length > 0) {
        const entry = data.progress[0]
        if (entry && typeof entry.lastPageRead === 'number') {
          if (entry.updatedAt != null) {
            const ts = new Date(entry.updatedAt).getTime()
            if (Number.isFinite(ts)) lastUpdatedAt = ts
          }
          seedSyncedPage(entry.lastPageRead)
          return {
            lastPageRead: entry.lastPageRead,
            scrollPosition: entry.scrollPosition ?? null
          }
        }
      }
    } catch {
      // Silent fail — no saved progress
    }
    return null
  }

  function destroy() {
    void flush()
  }

  async function resolveConflict(page: number, scrollPosition: number | null, useServer: boolean) {
    if (useServer) {
      // Accept server's progress — clear conflict and restore from server
      conflictData.value = null
      return restoreProgress()
    }

    // Keep local — force a sync with a timestamp guaranteed to be newer
    // than the server's conflict data so the stale-check passes.
    const serverTs = conflictData.value?.updatedAt
    const forceUpdatedAt = serverTs
      ? new Date(serverTs).getTime() + 1000
      : Date.now()

    const mId = mangaId()
    const cId = chapterId()
    const total = totalPages()
    if (!mId || !cId || total === 0) return null

    const read = page >= Math.ceil(total * 0.9)
    const deviceLabel = typeof navigator !== 'undefined'
      ? (navigator.platform || 'unknown')
      : 'unknown'

    try {
      await authedFetch(dashboardApi('/reading-progress'), {
        method: 'PUT',
        body: {
          mangaId: mId,
          chapterId: cId,
          lastPageRead: page,
          read,
          scrollPosition,
          deviceLabel,
          updatedAt: forceUpdatedAt
        }
      })
      lastUpdatedAt = forceUpdatedAt
      conflictData.value = null
    } catch (err: unknown) {
      // If the force-PUT also 409s (another device wrote even newer data),
      // update conflictData with the fresh server values.
      const fetchErr = err as { data?: { statusCode?: number, data?: ProgressConflictData } }
      if (fetchErr.data?.statusCode === 409 && fetchErr.data.data) {
        conflictData.value = fetchErr.data.data
      }
      return null
    }
  }

  return {
    onPageChange,
    sync,
    flush,
    seedSyncedPage,
    restoreProgress,
    resolveConflict,
    destroy,
    lastUpdatedAt: () => lastUpdatedAt
  }
}
