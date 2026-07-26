<script setup lang="ts">
import type { EmberTheme } from '~/composables/useEmberTheme'

const props = withDefaults(defineProps<{
  layout?: 'compact' | 'settings'
}>(), {
  layout: 'settings'
})

const { theme, setTheme } = useEmberTheme()

const options: { value: EmberTheme, label: string, title: string, description: string }[] = [
  { value: 'dark', label: 'Dark', title: 'Dark', description: 'Default Ember Raven surfaces' },
  { value: 'light', label: 'Light', title: 'Light', description: 'Paper-bright reading' },
  { value: 'amber', label: 'Amber', title: 'Amber', description: 'Warm archive glow' },
  { value: 'contrast', label: 'Contrast', title: 'Contrast', description: 'High contrast for clarity' }
]
</script>

<template>
  <div
    v-if="props.layout === 'compact'"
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
      {{ option.label.charAt(0) }}
    </button>
  </div>

  <div
    v-else
    class="grid gap-2"
    role="radiogroup"
    aria-label="Site color theme"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      role="radio"
      class="flex items-start gap-3 w-full rounded-sm border px-3 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 active:scale-[0.99]"
      :class="theme === option.value
        ? 'border-primary/50 bg-primary/10 ring-1 ring-inset ring-primary/25'
        : 'border-default bg-muted/30 hover:bg-muted/60 hover:border-accented'"
      :aria-checked="theme === option.value"
      @click="setTheme(option.value)"
    >
      <span
        class="mt-0.5 size-4 shrink-0 rounded-full border-2 transition-colors"
        :class="theme === option.value
          ? 'border-primary bg-primary'
          : 'border-accented bg-default'"
        aria-hidden="true"
      />
      <span class="min-w-0 space-y-0.5">
        <span
          class="block font-display text-sm font-medium"
          :class="theme === option.value ? 'text-primary' : 'text-highlighted'"
        >
          {{ option.label }}
        </span>
        <span class="block text-xs text-muted leading-relaxed">
          {{ option.description }}
        </span>
      </span>
    </button>
  </div>
</template>
