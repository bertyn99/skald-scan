import type { DiscoverResponse, MangaFull } from '@skald-scan/shared'

import { dashboardApi } from '~/utils/dashboardApi'

export type ContinueProgressItem = {
  mangaId: string
  title: string
  coverUrl: string | null
  status: string
  chapterId: string
  chapterNumber: number
  lastPageRead: number
  lastReadAt: number
  chapterCount?: number
}

export function useDiscoverHome() {
  const { fetchEngagement } = useEngagement()
  const { loggedIn } = useAuthSession()
  const catalog = useMemberCatalog()

  const { data: discover, pending: discoverPending } = useFetch<DiscoverResponse>(
    dashboardApi('/discover'),
    { key: 'discover-home' }
  )

  const continueItems = ref<ContinueProgressItem[]>([])
  const continuePending = ref(false)

  const featuredManga = computed(() => discover.value?.popular[0] ?? null)

  const featuredId = computed(() => featuredManga.value?.id ?? null)

  const { data: featuredDetail } = useAsyncData(
    () => (featuredId.value ? `featured-${featuredId.value}` : 'featured-none'),
    async () => {
      if (!featuredId.value) return null
      const response = await $fetch<{ manga: MangaFull }>(
        dashboardApi(`/manga/${featuredId.value}`)
      )
      return response.manga
    },
    { watch: [featuredId] }
  )

  const featuredDescription = computed(() => featuredDetail.value?.description ?? null)

  const featuredProgress = computed(() =>
    continueItems.value.find(item => item.mangaId === featuredId.value) ?? null
  )

  const featuredContinueTo = computed(() => {
    if (featuredProgress.value) {
      return `/read/${featuredProgress.value.mangaId}/${featuredProgress.value.chapterId}`
    }
    if (featuredManga.value) {
      return `/manga/${featuredManga.value.id}`
    }
    return undefined
  })

  const featuredContinueLabel = computed(() => {
    if (featuredProgress.value) {
      return `Continue Ch.${featuredProgress.value.chapterNumber}`
    }
    return 'Start reading'
  })

  async function loadContinue() {
    if (!loggedIn.value) {
      continueItems.value = []
      return
    }
    continuePending.value = true
    try {
      const data = await catalog.listProgress<{ items: ContinueProgressItem[] }>()
      continueItems.value = data.items ?? []
    } catch {
      continueItems.value = []
    } finally {
      continuePending.value = false
    }
  }

  onMounted(() => {
    loadContinue()
  })

  watch(loggedIn, () => {
    loadContinue()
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
    continueItems,
    continuePending,
    loggedIn,
    featuredManga,
    featuredDescription,
    featuredContinueTo,
    featuredContinueLabel,
    featuredProgress,
    loadContinue
  }
}
