import { resolveAdaptivePageQuality } from '@skald-scan/shared'
import { useNetwork } from '@vueuse/core'

import { useViewportWide } from './useViewportWide'

export function useAdaptivePageQuality(offline: Ref<boolean> = ref(false)) {
  const isWide = useViewportWide()
  const { effectiveType, saveData } = useNetwork()

  const pageEncodeQuality = computed(() => resolveAdaptivePageQuality({
    mobile: !isWide.value,
    effectiveType: effectiveType.value,
    offline: offline.value,
    saveData: saveData.value
  }))

  return { pageEncodeQuality }
}
