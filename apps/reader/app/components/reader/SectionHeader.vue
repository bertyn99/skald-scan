<script setup lang="ts">
defineProps<{
  overline?: string
  title: string
  to?: string
}>()
</script>

<template>
  <div class="flex items-end justify-between gap-4 mb-6">
    <div>
      <p
        v-if="overline"
        class="font-mono text-xs text-primary uppercase tracking-[0.2em]"
      >
        {{ overline }}
      </p>
      <h2 class="font-display text-2xl font-bold mt-1 text-highlighted">
        {{ title }}
      </h2>
    </div>
    <NuxtLink
      v-if="to"
      :to="to"
      class="font-display text-sm font-medium uppercase tracking-wider text-primary hover:text-primary/80 transition-colors shrink-0"
    >
      View all →
    </NuxtLink>
  </div>
</template>
