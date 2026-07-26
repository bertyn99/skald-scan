import { useMediaQuery } from '@vueuse/core'

export function useViewportWide() {
  return useMediaQuery('(min-width: 768px)')
}
