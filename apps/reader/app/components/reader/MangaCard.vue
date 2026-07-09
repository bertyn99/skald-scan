<template>
  <NuxtLink
    :to="target"
    class="group block"
  >
    <article class="relative transition-transform duration-200 ease-out group-hover:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0">
      <div class="corners">
        <span class="corner-tr" />
        <span class="corner-bl" />
        <div class="relative aspect-[2/3] overflow-hidden bg-muted scanline">
          <img
            v-if="displayCoverUrl"
            :src="displayCoverUrl"
            :alt="manga.title"
            class="cover-img w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
            loading="lazy"
          >
          <div
            v-else
            class="w-full h-full flex items-center justify-center dot-grid text-primary/20"
          >
            <UIcon
              name="i-lucide-book-open"
              class="w-8 h-8"
            />
          </div>

          <div class="cover-grid" />

          <ReaderStatusBadge
            :status="manga.status"
            size="xs"
            class="absolute top-2 right-2 z-10"
          />

          <div
            v-if="manga.lastReadChapter != null"
            class="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-2 z-10"
          >
            <ReaderProgressBar
              v-if="manga.chapterCount > 0"
              :percent="readPercent"
              :show-label="true"
              :chapter="`Ch. ${manga.lastReadChapter}`"
              size="sm"
            />
            <span
              v-else
              class="font-mono text-xs text-white drop-shadow-lg"
            >Ch. {{ manga.lastReadChapter }}</span>
          </div>
        </div>
      </div>

      <div class="p-2 space-y-0.5">
        <h3 class="text-sm font-medium leading-tight line-clamp-2 group-hover:text-primary transition-colors">
          {{ manga.title }}
        </h3>
        <p class="text-xs text-muted">
          {{ manga.chapterCount }} chapter{{ manga.chapterCount !== 1 ? 's' : '' }}
        </p>
      </div>
    </article>
  </NuxtLink>
</template>

<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'

const props = defineProps<{
  manga: MangaListItem
  to?: string
}>()

const target = computed(() => props.to ?? `/manga/${props.manga.id}`)
const displayCoverUrl = computed(() => mangaCoverUrl(props.manga.id, props.manga.coverUrl))

const readPercent = computed(() => {
  if (props.manga.chapterCount <= 0 || props.manga.lastReadChapter == null) return 0
  return Math.min(100, Math.round((props.manga.lastReadChapter / props.manga.chapterCount) * 100))
})
</script>
