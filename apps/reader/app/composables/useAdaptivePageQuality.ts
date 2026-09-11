import type { MaybeRefOrGetter } from 'vue'
import type { ImageQuality } from '@skald-scan/shared'
import {
  isSlowPageNetwork,
  resolveAdaptivePageQuality,
  resolveAdaptivePageWidth
} from '@skald-scan/shared'
import { useNetwork } from '@vueuse/core'

import { pageImageSizes } from '~/utils/page-image-modifiers'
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

  const adaptiveInput = computed(() => {
    const network = frozenNetwork.value
    return {
      mobile: network?.mobile ?? false,
      effectiveType: network?.effectiveType,
      saveData: network?.saveData ?? false,
      offline: toValue(options.offline),
      imageQuality: toValue(options.imageQuality)
    }
  })

  const pageEncodeQuality = computed(() => resolveAdaptivePageQuality(adaptiveInput.value))
  const pageMaxWidth = computed(() => resolveAdaptivePageWidth(adaptiveInput.value))
  const dataSaver = computed(() => {
    if (toValue(options.offline)) {
      return false
    }
    const network = frozenNetwork.value
    if (network == null) {
      return false
    }
    return isSlowPageNetwork(network)
  })
  const pageSizes = computed(() => pageImageSizes({
    offline: toValue(options.offline),
    maxWidth: pageMaxWidth.value
  }))

  return {
    pageEncodeQuality,
    pageMaxWidth,
    pageSizes,
    dataSaver
  }
}
