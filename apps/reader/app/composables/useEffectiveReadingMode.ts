import { ReadingMode } from '@skald-scan/shared'

import { useViewportWide } from './useViewportWide'

export function useEffectiveReadingMode(
  suggestedMode: Ref<ReadingMode | null | undefined>,
  storedMode: ComputedRef<ReadingMode | null>
) {
  const viewportWide = useViewportWide()

  const effectiveMode = computed(() => {
    if (storedMode.value != null) return storedMode.value

    const suggested = suggestedMode.value ?? ReadingMode.ContinuousVertical
    if (!viewportWide.value) {
      if (suggested === ReadingMode.RtlPaged || suggested === ReadingMode.LtrPaged) {
        return ReadingMode.ContinuousVertical
      }
    }
    return suggested
  })

  return { effectiveMode, viewportWide }
}
