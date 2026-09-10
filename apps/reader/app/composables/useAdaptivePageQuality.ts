import type { MaybeRefOrGetter } from 'vue'
import { ImageQuality, resolveAdaptivePageQuality } from '@skald-scan/shared'
import { useNetwork } from '@vueuse/core'

import { useViewportWide } from './useViewportWide'

type NetworkSnapshot = {
  mobile: boolean
  effectiveType: string | undefined | null
  saveData: boolean
}

export function useAdaptivePageQuality(options: {
  offline: MaybeRefOrGetter<boolean>
  imageQuality: MaybeRefOrGetter<ImageQuality>
  chapterKey: MaybeRefOrGetter<string>
}) {
  const isWide = useViewportWide()
  const { effectiveType, saveData } = useNetwork()
  const frozenNetwork = ref<NetworkSnapshot | null>(null)

  function captureNetwork() {
    frozenNetwork.value = {
      mobile: !isWide.value,
      effectiveType: effectiveType.value,
      saveData: Boolean(saveData.value)
    }
  }

  onMounted(() => {
    captureNetwork()
  })

  watch(
    () => toValue(options.chapterKey),
    () => {
      if (import.meta.client) {
        captureNetwork()
      }
    }
  )

  const pageEncodeQuality = computed(() => {
    const network = frozenNetwork.value
    if (network == null) {
      return undefined
    }
    return resolveAdaptivePageQuality({
      mobile: network.mobile,
      effectiveType: network.effectiveType,
      saveData: network.saveData,
      offline: toValue(options.offline),
      imageQuality: toValue(options.imageQuality)
    })
  })

  return { pageEncodeQuality }
}
