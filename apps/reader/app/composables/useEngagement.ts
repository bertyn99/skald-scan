import type { EngagementResponse } from '@skald-scan/shared'

const MAX_BATCH = 50

export function useEngagement() {
  const { authedFetch } = useAuthedFetch()
  const token = useState<string | null>('auth-token')
  const cache = useState<Record<string, boolean>>('engagement-likes', () => ({}))

  async function fetchEngagement(mangaIds: string[]) {
    if (!token.value || mangaIds.length === 0) return

    const unique = [...new Set(mangaIds)]
    for (let i = 0; i < unique.length; i += MAX_BATCH) {
      const chunk = unique.slice(i, i + MAX_BATCH)
      const response = await authedFetch<EngagementResponse>(
        `/api/proxy/me/engagement?mangaIds=${chunk.join(',')}`
      )
      for (const item of response.items) {
        cache.value[item.mangaId] = item.likedByMe
      }
    }
  }

  function isLiked(mangaId: string) {
    return cache.value[mangaId] ?? false
  }

  async function toggleLike(mangaId: string) {
    if (!token.value) return null

    const wasLiked = isLiked(mangaId)
    cache.value[mangaId] = !wasLiked

    try {
      const response = wasLiked
        ? await authedFetch<{ liked: boolean, likeCount: number }>(`/api/proxy/manga/${mangaId}/like`, { method: 'DELETE' })
        : await authedFetch<{ liked: boolean, likeCount: number }>(`/api/proxy/manga/${mangaId}/like`, { method: 'POST' })
      cache.value[mangaId] = response.liked
      return response
    } catch {
      cache.value[mangaId] = wasLiked
      throw new Error('Failed to update like')
    }
  }

  return { fetchEngagement, isLiked, toggleLike }
}
