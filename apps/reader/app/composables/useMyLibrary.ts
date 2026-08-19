import type { MyLibraryMangaStatusResponse } from '@skald-scan/shared'

/**
 * Personal Library (starred Manga list for the signed-in Member).
 */
export function useMyLibrary() {
  const { isMember, authHeaders } = useMemberAccess()
  const catalog = useMemberCatalog()

  async function fetchSavedStatus(mangaId: string): Promise<boolean> {
    const data = await catalog.libraryStatus(mangaId) as MyLibraryMangaStatusResponse
    return data.saved
  }

  async function addToLibrary(mangaId: string): Promise<void> {
    await catalog.addToLibrary(mangaId)
  }

  async function removeFromLibrary(mangaId: string): Promise<void> {
    await catalog.removeFromLibrary(mangaId)
  }

  async function setSaved(mangaId: string, saved: boolean): Promise<void> {
    if (saved) {
      await addToLibrary(mangaId)
    } else {
      await removeFromLibrary(mangaId)
    }
  }

  return {
    loggedIn: isMember,
    authHeaders,
    fetchSavedStatus,
    addToLibrary,
    removeFromLibrary,
    setSaved
  }
}
