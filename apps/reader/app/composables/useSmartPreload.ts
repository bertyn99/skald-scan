import { isSlowPageNetwork } from '@skald-scan/shared'
import { useNetwork } from '@vueuse/core'
import { useOfflineCache } from './useOfflineCache'
import { shouldPreloadNextChapter } from '~/utils/page-load-window'

export function useSmartPreload(
  mangaId: () => string,
  nextChapterId: Ref<string | null>,
  precacheEnabled: Ref<boolean>,
  currentPage: Ref<number>,
  totalPages: Ref<number>
) {
  const { loggedIn } = useUserSession()
  const { isOnline, cacheChapter } = useOfflineCache()
  const { effectiveType, saveData } = useNetwork()
  const isPreloading = ref(false)
  const preloadedChapterId = ref<string | null>(null)

  let timer: ReturnType<typeof setTimeout> | null = null

  function shouldSkipForNetwork(): boolean {
    return isSlowPageNetwork({
      effectiveType: effectiveType.value,
      saveData: saveData.value
    })
  }

  function tryPreload() {
    if (timer) clearTimeout(timer)
    if (!loggedIn.value) return
    if (!precacheEnabled.value) return
    if (!isOnline.value) return
    const chapterId = nextChapterId.value
    if (!chapterId) return
    if (preloadedChapterId.value === chapterId) return
    if (shouldSkipForNetwork()) return
    if (!shouldPreloadNextChapter(currentPage.value, totalPages.value)) return

    isPreloading.value = true

    timer = setTimeout(async () => {
      if (!loggedIn.value || !precacheEnabled.value || !isOnline.value) {
        isPreloading.value = false
        return
      }
      if (shouldSkipForNetwork()) {
        isPreloading.value = false
        return
      }
      if (!shouldPreloadNextChapter(currentPage.value, totalPages.value)) {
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
  }

  watch([nextChapterId, currentPage, totalPages], tryPreload, { immediate: true })

  onScopeDispose(() => {
    if (timer) clearTimeout(timer)
  })

  return {
    isPreloading,
    preloadedChapterId
  }
}
