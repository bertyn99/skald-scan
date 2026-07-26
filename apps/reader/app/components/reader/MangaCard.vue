<template>
  <NuxtLink
    :to="target"
    class="group block focus-visible:outline-none"
  >
    <article
      class="corners relative bg-elevated border border-default clip-cut-sm overflow-hidden transition-all duration-200 hover:border-primary hover:shadow-[0_0_24px_var(--raven-glow-strong)] hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:hover:shadow-none"
    >
      <div class="relative aspect-[2/3] overflow-hidden scanline bg-muted">
        <div class="cover-grid" />

        <img
          v-if="displayCoverUrl"
          :src="displayCoverUrl"
          :alt="manga.title"
          class="absolute inset-0 z-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          loading="lazy"
        >
        <div
          v-else
          class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-primary/30"
        >
          <UIcon
            name="i-lucide-book-open"
            class="w-8 h-8"
          />
          <span class="font-mono text-[10px] uppercase tracking-widest text-dimmed">No cover</span>
        </div>

        <span
          class="absolute top-2 left-2 z-10 font-mono font-medium uppercase tracking-wider text-[9px] px-2 py-0.5 clip-cut-sm backdrop-blur-sm"
          :class="badgeClass"
        >
          {{ statusMeta.label }}
        </span>

        <div
          class="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity motion-reduce:opacity-100"
          @click.stop.prevent
        >
          <ReaderLikeButton :manga-id="manga.id" />
        </div>

        <div
          v-if="showProgress"
          class="absolute bottom-0 left-0 right-0 z-10 bg-gradient-to-t from-default/95 via-default/60 to-transparent p-3 pt-8"
        >
          <div class="flex items-center justify-between mb-1">
            <span class="font-mono text-[10px] text-highlighted">
              Ch. {{ manga.lastReadChapter }}
            </span>
            <span class="font-mono text-[10px] text-primary">
              {{ readPercent }}%
            </span>
          </div>
          <div class="h-0.5 bg-accented rounded-sm overflow-hidden">
            <div
              class="h-full bg-primary rounded-sm transition-[width] duration-300 ease-out motion-reduce:transition-none"
              :style="{ width: `${readPercent}%` }"
            />
          </div>
        </div>
      </div>

      <div class="p-3">
        <h3 class="font-display text-sm font-semibold text-highlighted leading-tight mb-1 line-clamp-1 group-hover:text-primary transition-colors">
          {{ manga.title }}
        </h3>
        <p class="font-mono text-[10px] text-toned">
          <template v-if="showProgress">
            {{ manga.chapterCount }} ch · {{ isComplete ? 'Complete' : `${readPercent}% read` }}
          </template>
          <template v-else>
            {{ manga.chapterCount }} ch
          </template>
        </p>
      </div>
    </article>
  </NuxtLink>
</template>

<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'
import { MangaStatus } from '@skald-scan/shared'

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

const showProgress = computed(() => props.manga.lastReadChapter != null)

const isComplete = computed(() =>
  props.manga.status === MangaStatus.Completed || readPercent.value >= 100
)

const statusMeta = computed((): { label: string } => {
  switch (props.manga.status) {
    case MangaStatus.Ongoing:
      return { label: 'Ongoing' }
    case MangaStatus.Completed:
      return { label: 'Completed' }
    case MangaStatus.Hiatus:
      return { label: 'Hiatus' }
    case MangaStatus.Cancelled:
      return { label: 'Cancelled' }
    default: {
      const _exhaustive: never = props.manga.status
      return _exhaustive
    }
  }
})

/** Matches showcase badgeClass patterns from brand-showcase mangaCard(). */
const badgeClass = computed(() => {
  switch (props.manga.status) {
    case MangaStatus.Ongoing:
      return 'bg-primary text-inverted'
    case MangaStatus.Completed:
      return 'bg-accented text-muted'
    case MangaStatus.Hiatus:
      return 'bg-primary/30 text-primary border border-primary/30'
    case MangaStatus.Cancelled:
      return 'bg-error/20 text-error border border-error/30'
    default: {
      const _exhaustive: never = props.manga.status
      return _exhaustive
    }
  }
})
</script>
