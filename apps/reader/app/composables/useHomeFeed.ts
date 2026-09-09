import type { HomeResponse, HomeSection } from '@skald-scan/shared'

import { dashboardApi } from '~/utils/dashboardApi'
import type { ContinueProgressItem } from './useDiscoverHome'

export type { ContinueProgressItem }

export function useHomeFeed() {
  const { fetchEngagement } = useEngagement()
  const { loggedIn } = useUserSession()
  const catalog = useMemberCatalog()

  const { data: home, pending: homePending } = useFetch<HomeResponse>(
    dashboardApi('/home'),
    { key: 'home-feed' }
  )

  const continueItems = ref<ContinueProgressItem[]>([])
  const continuePending = ref(false)

  const featuredSection = computed(() =>
    home.value?.sections.find((section): section is Extract<HomeSection, { type: 'featured' }> =>
      section.type === 'featured'
    ) ?? null
  )

  const featuredManga = computed(() => featuredSection.value?.manga ?? null)
  const featuredDescription = computed(() => featuredSection.value?.description ?? null)

  const featuredProgress = computed(() =>
    featuredManga.value
      ? continueItems.value.find(item => item.mangaId === featuredManga.value?.id) ?? null
      : null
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

  watch(home, async (feed) => {
    if (!feed) return
    const ids = feed.sections.flatMap((section) => {
      if (section.type === 'featured') return section.manga ? [section.manga.id] : []
      if (section.type === 'continue_reading') return []
      if (section.type === 'algo_genres') return section.rails.flatMap(rail => rail.manga.map(m => m.id))
      return section.manga.map(m => m.id)
    })
    await fetchEngagement(ids)
  }, { immediate: true })

  return {
    home,
    homePending,
    continueItems,
    continuePending,
    loggedIn,
    featuredSection,
    featuredManga,
    featuredDescription,
    featuredContinueTo,
    featuredContinueLabel,
    featuredProgress,
    loadContinue
  }
}
