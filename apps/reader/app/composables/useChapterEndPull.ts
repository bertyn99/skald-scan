import { computed, onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'
import { useTimeoutFn } from '@vueuse/core'

import {
  CHAPTER_END_PULL_DEADZONE,
  CHAPTER_END_PULL_THRESHOLD,
  chapterEndPullContentTransform,
  chapterEndPullProgress,
  forwardPullDelta,
  isAtContentEnd,
  rubberBandPull,
  shouldCommitChapterEndPull,
  type ChapterEndPullAxis
} from '~/utils/chapter-end-pull'

const WHEEL_OPTS: AddEventListenerOptions = { passive: false, capture: true }
const MOVE_OPTS: AddEventListenerOptions = { passive: false }

export function useChapterEndPull(options: {
  container: Ref<HTMLElement | null>
  axis: MaybeRefOrGetter<ChapterEndPullAxis>
  enabled: MaybeRefOrGetter<boolean>
  onCommit: () => void
}) {
  const rawPull = ref(0)
  const settling = ref(false)
  const dragging = ref(false)
  const prefersReducedMotion = ref(false)

  let startX = 0
  let startY = 0
  let tracking = false
  let committed = false
  let pointerId: number | null = null
  let boundEl: HTMLElement | null = null

  const axis = computed(() => toValue(options.axis))
  const enabled = computed(() => toValue(options.enabled))

  const visualOffset = computed(() =>
    prefersReducedMotion.value
      ? Math.min(rawPull.value, CHAPTER_END_PULL_THRESHOLD)
      : rubberBandPull(rawPull.value)
  )
  const progress = computed(() => chapterEndPullProgress(rawPull.value))
  const contentTransform = computed(() =>
    chapterEndPullContentTransform(visualOffset.value, axis.value)
  )

  const { start: startSettle, stop: stopSettle } = useTimeoutFn(() => {
    void finishPull()
  }, 280, { immediate: false })

  const { start: startSnapDone, stop: stopSnapDone } = useTimeoutFn(() => {
    settling.value = false
  }, 280, { immediate: false })

  function atContentEnd(): boolean {
    const el = options.container.value
    if (!el) return false
    if (axis.value === 'y') {
      return isAtContentEnd({
        scroll: el.scrollTop,
        client: el.clientHeight,
        scrollSize: el.scrollHeight
      })
    }
    return isAtContentEnd({
      scroll: Math.abs(el.scrollLeft),
      client: el.clientWidth,
      scrollSize: el.scrollWidth
    })
  }

  function eventOnStrip(event: Event): boolean {
    const el = options.container.value
    if (!el) return false
    const path = typeof event.composedPath === 'function' ? event.composedPath() : []
    if (path.includes(el)) return true
    const target = event.target
    return target instanceof Node && el.contains(target)
  }

  function resetPull() {
    tracking = false
    dragging.value = false
    pointerId = null
    rawPull.value = 0
    settling.value = false
    committed = false
    stopSettle()
    stopSnapDone()
  }

  async function finishPull() {
    stopSettle()
    tracking = false
    dragging.value = false
    pointerId = null

    if (!committed && enabled.value && shouldCommitChapterEndPull(progress.value)) {
      committed = true
      options.onCommit()
      rawPull.value = 0
      settling.value = false
      return
    }

    settling.value = rawPull.value > 0
    rawPull.value = 0
    if (prefersReducedMotion.value) {
      settling.value = false
      return
    }
    startSnapDone()
  }

  function onPointerDown(event: PointerEvent) {
    if (!enabled.value || committed) return
    tracking = true
    dragging.value = false
    startX = event.clientX
    startY = event.clientY
    pointerId = event.pointerId
    rawPull.value = 0
  }

  function onPointerMove(event: PointerEvent) {
    if (!tracking || pointerId !== event.pointerId || !enabled.value) return
    if (!atContentEnd() && rawPull.value === 0) {
      startX = event.clientX
      startY = event.clientY
      return
    }
    const forward = forwardPullDelta({
      dx: event.clientX - startX,
      dy: event.clientY - startY,
      axis: axis.value
    })
    if (forward < CHAPTER_END_PULL_DEADZONE && rawPull.value === 0) return

    dragging.value = true
    rawPull.value = Math.max(0, forward)
    const el = options.container.value
    if (el && pointerId !== null && !el.hasPointerCapture(pointerId)) {
      el.setPointerCapture(pointerId)
    }
    if (event.cancelable && rawPull.value > CHAPTER_END_PULL_DEADZONE) {
      event.preventDefault()
    }
  }

  function onPointerUp(event: PointerEvent) {
    if (pointerId !== null && event.pointerId !== pointerId) return
    if (!tracking && rawPull.value === 0) return
    void finishPull()
  }

  function onWheel(event: WheelEvent) {
    if (!enabled.value || committed || dragging.value) return
    if (!eventOnStrip(event)) return
    const forward = axis.value === 'y' ? event.deltaY : event.deltaX || event.deltaY
    if (forward <= 0) {
      if (rawPull.value > 0) {
        rawPull.value = 0
        stopSettle()
      }
      return
    }
    if (!atContentEnd() && rawPull.value === 0) return
    if (event.cancelable) event.preventDefault()
    rawPull.value = Math.min(CHAPTER_END_PULL_THRESHOLD * 1.35, rawPull.value + forward)
    startSettle()
  }

  function unbindStrip(el: HTMLElement) {
    el.removeEventListener('pointerdown', onPointerDown)
    el.removeEventListener('pointermove', onPointerMove, MOVE_OPTS)
    el.removeEventListener('pointerup', onPointerUp)
    el.removeEventListener('pointercancel', onPointerUp)
  }

  function bindStrip(el: HTMLElement) {
    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove, MOVE_OPTS)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
  }

  if (import.meta.client) {
    prefersReducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.addEventListener('wheel', onWheel, WHEEL_OPTS)
  }

  watch(() => options.container.value, (el) => {
    if (boundEl) {
      unbindStrip(boundEl)
      boundEl = null
    }
    if (!el) return
    boundEl = el
    bindStrip(el)
  }, { flush: 'post', immediate: true })

  watch(enabled, (on) => {
    if (!on) resetPull()
  })

  onBeforeUnmount(() => {
    if (boundEl) {
      unbindStrip(boundEl)
      boundEl = null
    }
    if (import.meta.client) {
      window.removeEventListener('wheel', onWheel, WHEEL_OPTS)
    }
    resetPull()
  })

  return {
    progress,
    visualOffset,
    contentTransform,
    settling,
    dragging,
    resetPull
  }
}
