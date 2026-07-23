<script setup lang="ts">
import type { EmberTheme } from '~/composables/useEmberTheme'

const { theme, setTheme } = useEmberTheme()

const options: { value: EmberTheme, label: string, title: string }[] = [
  { value: 'dark', label: 'D', title: 'Dark' },
  { value: 'light', label: 'L', title: 'Light' },
  { value: 'amber', label: 'A', title: 'Amber' },
  { value: 'contrast', label: 'C', title: 'Contrast' }
]
</script>

<template>
  <div
    class="flex gap-0.5 p-0.5 bg-muted ring ring-default clip-cut-sm"
    role="group"
    aria-label="Theme"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="min-w-7 px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider transition-colors duration-200 hover:bg-accented hover:text-primary focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1 active:scale-95"
      :class="theme === option.value
        ? 'bg-primary text-inverted font-bold'
        : 'text-muted'"
      :aria-pressed="theme === option.value"
      :title="option.title"
      :aria-label="option.title"
      @click="setTheme(option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>
