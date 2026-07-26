import { useNetwork } from '@vueuse/core'
import { useOfflineCache } from './useOfflineCache'

export function useSmartPreload(
  mangaId: () => string,
  nextChapterId: Ref<string | null>,
  precacheEnabled: Ref<boolean>
) {
  const { loggedIn } = useAuthSession()
  const { isOnline, cacheChapter } = useOfflineCache()
  const { effectiveType } = useNetwork()
  const isPreloading = ref(false)
  const preloadedChapterId = ref<string | null>(null)

  let timer: ReturnType<typeof setTimeout> | null = null

  watch(nextChapterId, (chapterId) => {
    if (timer) clearTimeout(timer)
    if (!loggedIn.value) return
    if (!precacheEnabled.value) return
    if (!isOnline.value) return
    if (!chapterId) return

    if (effectiveType.value === 'slow-2g' || effectiveType.value === '2g') return

    isPreloading.value = true

    timer = setTimeout(async () => {
      if (!loggedIn.value || !precacheEnabled.value || !isOnline.value) {
        isPreloading.value = false
        return
      }
      try {
        await cacheChapter(mangaId(), chapterId)
        preloadedChapterId.value = chapterId
      } catch {
        // Preload is best-effort
      } finally {
        isPreloading.value = false
      }
    }, 2000)
  })

  onScopeDispose(() => {
    if (timer) clearTimeout(timer)
  })

  return {
    isPreloading,
    preloadedChapterId
  }
}
