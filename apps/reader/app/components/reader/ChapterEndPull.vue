<script setup lang="ts">
import type { ChapterEndPullAxis } from '~/utils/chapter-end-pull'

const props = defineProps<{
  progress: number
  axis: ChapterEndPullAxis
  settling?: boolean
}>()

const CIRCUMFERENCE = 2 * Math.PI * 16

const visible = computed(() => props.progress > 0.02)
const dashOffset = computed(() => CIRCUMFERENCE * (1 - props.progress))
const arrowIcon = computed(() =>
  props.axis === 'y' ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'
)
const ready = computed(() => props.progress >= 1)
</script>

<template>
  <div
    class="chapter-end-pull pointer-events-none absolute z-[9] flex justify-center"
    :class="axis === 'y'
      ? 'inset-x-0 bottom-[max(4.5rem,env(safe-area-inset-bottom))]'
      : 'top-1/2 right-3 -translate-y-1/2'"
    :aria-hidden="!visible"
  >
    <div
      class="relative size-12 text-white/80"
      :class="visible ? 'opacity-100' : 'opacity-0'"
      :style="{
        transition: settling ? 'opacity 0.28s cubic-bezier(0.16, 1, 0.3, 1)' : 'none'
      }"
    >
      <svg
        class="absolute inset-0 size-12 -rotate-90"
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="20"
          cy="20"
          r="16"
          class="stroke-white/15"
          stroke-width="2"
        />
        <circle
          cx="20"
          cy="20"
          r="16"
          class="stroke-primary"
          stroke-width="2"
          stroke-linecap="round"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
          :style="{
            transition: settling ? 'stroke-dashoffset 0.28s cubic-bezier(0.16, 1, 0.3, 1)' : 'none'
          }"
        />
      </svg>
      <UIcon
        :name="arrowIcon"
        class="absolute inset-0 m-auto size-5"
        :class="ready ? 'text-primary' : 'text-white/70'"
      />
    </div>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: reduce) {
  .chapter-end-pull :deep(*) {
    transition: none !important;
  }
}
</style>
