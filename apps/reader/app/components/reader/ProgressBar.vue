<template>
  <div class="w-full">
    <div
      v-if="showLabel"
      class="mb-1 flex items-center justify-between"
    >
      <span
        v-if="chapter"
        class="font-mono text-xs text-muted"
      >{{ chapter }}</span>
      <span class="ml-auto font-mono text-xs text-muted">{{ Math.round(clampedPercent) }}%</span>
    </div>
    <div
      class="w-full overflow-hidden bg-elevated"
      :class="trackHeightClass"
    >
      <div
        class="h-full ease-out transition-[width] duration-[400ms] motion-reduce:transition-none"
        :style="[fillWidthStyle, { background: 'linear-gradient(90deg, var(--color-primary-600), var(--color-primary-400))' }]"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  percent: number
  chapter?: string
  size?: 'sm' | 'md' | 'lg'
  showLabel?: boolean
}>(), {
  size: 'sm',
  showLabel: true
})

const clampedPercent = computed(() => Math.max(0, Math.min(100, props.percent)))

const trackHeightClass = computed(() => {
  switch (props.size) {
    case 'sm':
      return 'h-1'
    case 'md':
      return 'h-1.5'
    case 'lg':
      return 'h-2'
    default:
      return 'h-1'
  }
})

const fillWidthStyle = computed(() => ({
  width: `${clampedPercent.value}%`
}))
</script>
