import { ref, watch, onScopeDispose, type Ref } from 'vue'
import { useOfflineCache } from './useOfflineCache'

type NetworkInfo = { effectiveType?: string }

function getNetworkEffectiveType(): string | undefined {
  if (typeof navigator === 'undefined') return undefined
  const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection
  return conn?.effectiveType
}

export function useSmartPreload(
  mangaId: () => string,
  nextChapterId: Ref<string | null>,
  precacheEnabled: Ref<boolean>
) {
  const offlineCache = useOfflineCache()
  const isPreloading = ref(false)
  const preloadedChapterId = ref<string | null>(null)

  let timer: ReturnType<typeof setTimeout> | null = null

  watch(nextChapterId, (chapterId) => {
    if (timer) clearTimeout(timer)
    if (!precacheEnabled.value) return
    if (!navigator.onLine) return
    if (!chapterId) return

    const effectiveType = getNetworkEffectiveType()
    if (effectiveType === 'slow-2g' || effectiveType === '2g') return

    isPreloading.value = true

    timer = setTimeout(async () => {
      // Re-check conditions inside timeout — they can change in 2s
      if (!precacheEnabled.value || !navigator.onLine) {
        isPreloading.value = false
        return
      }
      try {
        await offlineCache.cacheChapter(mangaId(), chapterId)
        preloadedChapterId.value = chapterId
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
