import { isSlowPageNetwork, pageUrl } from '@skald-scan/shared'
import { useNetwork } from '@vueuse/core'
import { useOfflineCache } from './useOfflineCache'
import { NEXT_CHAPTER_PREFETCH_PAGES, shouldPreloadNextChapter } from '~/utils/page-load-window'

export function useSmartPreload(
  mangaId: () => string,
  nextChapterId: Ref<string | null>,
  precacheEnabled: Ref<boolean>,
  currentPage: Ref<number>,
  totalPages: Ref<number>
) {
  const { isOnline } = useOfflineCache()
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
    if (!precacheEnabled.value) return
    if (!isOnline.value) return
    const chapterId = nextChapterId.value
    if (!chapterId) return
    if (preloadedChapterId.value === chapterId) return
    if (shouldSkipForNetwork()) return
    if (!shouldPreloadNextChapter(currentPage.value, totalPages.value)) return

    isPreloading.value = true

    timer = setTimeout(async () => {
      if (!precacheEnabled.value || !isOnline.value) {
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
        for (let page = 1; page <= NEXT_CHAPTER_PREFETCH_PAGES; page++) {
          const url = pageUrl({
            mangaId: mangaId(),
            chapterId,
            page,
            via: 'reader',
            w: 800
          })
          await fetch(url)
        }
        preloadedChapterId.value = chapterId
      } catch {
        // Prefetch is best-effort and must never write the offline download cache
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
