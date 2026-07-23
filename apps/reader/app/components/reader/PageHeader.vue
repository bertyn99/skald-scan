<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  description?: string
  /** Small uppercase HUD label above the title. Use sparingly. */
  overline?: string
}>(), {
  description: undefined,
  overline: undefined
})
</script>

<template>
  <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div class="flex items-start gap-3 min-w-0">
      <div
        class="section-accent mt-1"
        aria-hidden="true"
      />
      <div class="min-w-0 space-y-1">
        <p
          v-if="overline"
          class="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-primary"
        >
          {{ overline }}
        </p>
        <h1 class="font-display text-2xl md:text-3xl font-bold tracking-tight text-highlighted">
          {{ title }}
        </h1>
        <p
          v-if="description"
          class="text-sm text-muted max-w-2xl"
        >
          {{ description }}
        </p>
        <slot name="meta" />
      </div>
    </div>
    <div
      v-if="$slots.actions"
      class="flex flex-wrap items-center gap-2 sm:shrink-0"
    >
      <slot name="actions" />
    </div>
  </div>
</template>
