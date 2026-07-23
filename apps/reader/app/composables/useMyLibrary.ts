import type { MyLibraryMangaStatusResponse } from '@skald-scan/shared'

/**
 * Personal starred manga (backed by the per-user Favorites collection).
 */
export function useMyLibrary() {
  const { loggedIn } = useAuthSession()
  const { authedFetch, authHeaders } = useAuthedFetch()

  async function fetchSavedStatus(mangaId: string): Promise<boolean> {
    if (!loggedIn.value) {
      return false
    }
    const data = await authedFetch<MyLibraryMangaStatusResponse>(
      dashboardApi(`/my-library/${mangaId}`)
    )
    return data.saved
  }

  async function addToLibrary(mangaId: string): Promise<void> {
    await authedFetch(dashboardApi(`/my-library/${mangaId}`), { method: 'POST' })
  }

  async function removeFromLibrary(mangaId: string): Promise<void> {
    await authedFetch(dashboardApi(`/my-library/${mangaId}`), { method: 'DELETE' })
  }

  async function setSaved(mangaId: string, saved: boolean): Promise<void> {
    if (saved) {
      await addToLibrary(mangaId)
    } else {
      await removeFromLibrary(mangaId)
    }
  }

  return {
    loggedIn,
    authHeaders,
    fetchSavedStatus,
    addToLibrary,
    removeFromLibrary,
    setSaved
  }
}
