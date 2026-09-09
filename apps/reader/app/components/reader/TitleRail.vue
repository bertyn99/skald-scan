<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'

defineProps<{
  title: string
  manga: MangaListItem[]
  seeAllTo?: string
}>()
</script>

<template>
  <section
    v-if="manga.length > 0"
    class="space-y-3"
  >
    <div class="flex items-center justify-between gap-3">
      <h2 class="font-display text-lg font-semibold text-highlighted">
        {{ title }}
      </h2>
      <NuxtLink
        v-if="seeAllTo"
        :to="seeAllTo"
        class="text-sm text-primary hover:underline"
      >
        See all
      </NuxtLink>
    </div>
    <div class="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 -mx-1 px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      <ReaderMangaCard
        v-for="item in manga"
        :key="item.id"
        :manga="item"
        class="snap-start shrink-0 w-36 sm:w-40"
      />
    </div>
  </section>
</template>
