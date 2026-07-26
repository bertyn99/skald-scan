<template>
  <NuxtLink
    :to="target"
    class="group block focus-visible:outline-none"
  >
    <article class="relative transition-transform duration-200 ease-out group-hover:-translate-y-1 group-active:scale-[0.98] motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 motion-reduce:group-active:scale-100">
      <div class="corners">
        <span class="corner-tr" />
        <span class="corner-bl" />
        <div class="relative aspect-[2/3] overflow-hidden bg-hud scanline">
          <img
            v-if="displayCoverUrl"
            :src="displayCoverUrl"
            :alt="manga.title"
            class="cover-img w-full h-full object-cover transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            loading="lazy"
          >
          <div
            v-else
            class="w-full h-full flex flex-col items-center justify-center gap-2 dot-grid text-primary/30"
          >
            <UIcon
              name="i-lucide-book-open"
              class="w-8 h-8"
            />
            <span class="font-mono text-[10px] uppercase tracking-widest text-dimmed">No cover</span>
          </div>

          <div class="cover-grid" />

          <ReaderStatusBadge
            :status="manga.status"
            size="xs"
            class="absolute top-2 right-2 z-10"
          />

          <div
            class="absolute top-2 left-2 z-10"
            @click.stop.prevent
          >
            <ReaderLikeButton :manga-id="manga.id" />
          </div>

          <div
            v-if="manga.lastReadChapter != null"
            class="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2.5 z-10"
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

      <div class="pt-3 space-y-0.5">
        <h3 class="font-display text-sm font-semibold leading-tight line-clamp-2 text-highlighted group-hover:text-primary transition-colors">
          {{ manga.title }}
        </h3>
        <p class="font-mono text-[11px] uppercase tracking-wide text-muted">
          {{ manga.chapterCount }} ch
          <template v-if="manga.lastReadChapter != null">
            · {{ readPercent }}% read
          </template>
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
