import { computed, type CSSProperties, type Ref } from 'vue'
import { ReadingMode } from '@skald-scan/shared'

type KeyAction = 'prev-chapter' | 'next-chapter' | 'prev-page' | 'next-page' | 'none'

export function useReadingMode(
  mode: Ref<ReadingMode>,
  scrollContainer: Ref<HTMLElement | null>
) {
  const containerStyle = computed<CSSProperties>(() => {
    switch (mode.value) {
      case ReadingMode.RtlPaged:
        return {
          display: 'flex',
          flexDirection: 'row',
          direction: 'rtl',
          overflowX: 'auto',
          overflowY: 'hidden',
          scrollSnapType: 'x mandatory',
          overscrollBehavior: 'contain',
          touchAction: 'pan-x'
        }
      case ReadingMode.LtrPaged:
        return {
          display: 'flex',
          flexDirection: 'row',
          direction: 'ltr',
          overflowX: 'auto',
          overflowY: 'hidden',
          scrollSnapType: 'x mandatory',
          overscrollBehavior: 'contain',
          touchAction: 'pan-x'
        }
      case ReadingMode.ContinuousVertical:
        return {
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          touchAction: 'pan-y'
        }
      case ReadingMode.PagedWebtoon:
        return {
          overflowY: 'auto',
          scrollSnapType: 'y proximity',
          overscrollBehavior: 'contain',
          touchAction: 'pan-y'
        }
      default: {
        const _exhaustive: never = mode.value
        return _exhaustive
      }
    }
  })

  const pageWrapperStyle = computed<CSSProperties>(() => {
    const isPaged = mode.value === ReadingMode.RtlPaged || mode.value === ReadingMode.LtrPaged
    return {
      scrollSnapAlign: 'start',
      ...(isPaged ? { flexShrink: 0, width: '100%' } : {})
    }
  })

  const intersectionRoot = computed<HTMLElement | null>(() => {
    if (mode.value === ReadingMode.RtlPaged || mode.value === ReadingMode.LtrPaged) {
      return scrollContainer.value
    }
    return null
  })

  function handleKey(
    event: KeyboardEvent,
    ctx: { currentPage: number, totalPages: number, mode: ReadingMode }
  ): KeyAction {
    if (event.shiftKey) {
      if (event.key === 'ArrowLeft') {
        return 'prev-chapter'
      }
      if (event.key === 'ArrowRight') {
        return 'next-chapter'
      }
    }

    if (ctx.mode === ReadingMode.RtlPaged) {
      if (event.key === 'ArrowLeft') {
        return 'next-page'
      }
      if (event.key === 'ArrowRight') {
        return 'prev-page'
      }
      if (event.key === ' ') {
        return 'next-page'
      }
      return 'none'
    }

    if (ctx.mode === ReadingMode.LtrPaged) {
      if (event.key === 'ArrowLeft') {
        return 'prev-page'
      }
      if (event.key === 'ArrowRight') {
        return 'next-page'
      }
      if (event.key === ' ') {
        return 'next-page'
      }
      return 'none'
    }

    return 'none'
  }

  return {
    containerStyle,
    pageWrapperStyle,
    intersectionRoot,
    handleKey
  }
}
