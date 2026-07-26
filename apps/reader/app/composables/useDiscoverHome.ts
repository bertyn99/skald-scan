import type { DiscoverResponse } from '@skald-scan/shared'

export function useDiscoverHome() {
  const { fetchEngagement } = useEngagement()
  const { loggedIn, authedFetch } = useAuthSession()

  const { data: discover, pending: discoverPending } = useFetch<DiscoverResponse>(
    '/api/proxy/discover',
    { key: 'discover-home' }
  )

  const continueItem = ref<Awaited<ReturnType<typeof loadContinue>> | null>(null)
  const continuePending = ref(false)

  async function loadContinue() {
    if (!loggedIn.value) return null
    const progress = await authedFetch<{ manga: Array<{ mangaId: string, chapterId: string, lastPageRead: number }> }>(
      '/api/proxy/reading-progress'
    )
    const first = progress.manga?.[0]
    if (!first) return null
    return first
  }

  onMounted(async () => {
    if (!loggedIn.value) return
    continuePending.value = true
    try {
      continueItem.value = await loadContinue()
    } finally {
      continuePending.value = false
    }
  })

  watch(discover, async (feed) => {
    if (!feed) return
    const ids = [
      ...feed.popular.map(m => m.id),
      ...feed.rising.map(m => m.id),
      ...feed.byCategory.flatMap(r => r.manga.map(m => m.id))
    ]
    await fetchEngagement(ids)
  }, { immediate: true })

  return {
    discover,
    discoverPending,
    continueItem,
    continuePending,
    loggedIn
  }
}
