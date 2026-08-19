import type { EngagementResponse } from '@skald-scan/shared'

const MAX_BATCH = 50

export function useEngagement() {
  const { requireMember } = useMemberAccess()
  const catalog = useMemberCatalog()
  const cache = useState<Record<string, boolean>>('engagement-likes', () => ({}))

  async function fetchEngagement(mangaIds: string[]) {
    if (!requireMember() || mangaIds.length === 0) return

    const unique = [...new Set(mangaIds)]
    for (let i = 0; i < unique.length; i += MAX_BATCH) {
      const chunk = unique.slice(i, i + MAX_BATCH)
      const response = await catalog.listEngagement(chunk) as EngagementResponse
      for (const item of response.items) {
        cache.value[item.mangaId] = item.likedByMe
      }
    }
  }

  function isLiked(mangaId: string) {
    return cache.value[mangaId] ?? false
  }

  async function toggleLike(mangaId: string) {
    if (!requireMember()) return null

    const wasLiked = isLiked(mangaId)
    cache.value[mangaId] = !wasLiked

    try {
      const response = wasLiked
        ? await catalog.unlike(mangaId)
        : await catalog.like(mangaId)
      if (response) {
        cache.value[mangaId] = response.liked
      }
      return response
    } catch {
      cache.value[mangaId] = wasLiked
      throw new Error('Failed to update like')
    }
  }

  return { fetchEngagement, isLiked, toggleLike }
}
