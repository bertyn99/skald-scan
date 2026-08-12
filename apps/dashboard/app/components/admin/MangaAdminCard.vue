<template>
  <NuxtLink
    :to="`/library/${manga.id}`"
    class="group block"
  >
    <UCard
      variant="subtle"
      class="corners scanline"
      :ui="{
        root: 'overflow-hidden transition-all duration-200 hover:border-primary hover:shadow-[0_0_20px_rgba(217,119,6,0.12)]',
        body: 'p-0 sm:p-0'
      }"
    >
      <div class="aspect-[3/4] bg-muted relative">
        <img
          v-if="displayCoverUrl"
          :src="displayCoverUrl"
          :alt="manga.title"
          class="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          loading="lazy"
        >
        <div
          v-else
          class="w-full h-full flex items-center justify-center"
        >
          <UIcon
            name="i-lucide-book-open"
            class="size-8 text-muted"
          />
        </div>
        <div class="cover-grid" />
        <span
          class="corner-tr"
          aria-hidden="true"
        />
        <span
          class="corner-bl"
          aria-hidden="true"
        />
        <UBadge
          :color="statusColor"
          variant="subtle"
          size="xs"
          class="absolute top-2 right-2 z-10 font-mono uppercase tracking-wider"
        >
          {{ manga.status }}
        </UBadge>
      </div>

      <div class="p-3 space-y-1">
        <h3 class="text-sm font-display font-medium leading-snug line-clamp-2 group-hover:text-primary transition-colors">
          {{ manga.title }}
        </h3>
        <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-toned tabular-nums">
          {{ manga.chapterCount }} chapter{{ manga.chapterCount !== 1 ? 's' : '' }}
        </p>
      </div>
    </UCard>
  </NuxtLink>
</template>

<script setup lang="ts">
import { MangaStatus, type MangaListItem } from '@skald-scan/shared'

const props = defineProps<{
  manga: MangaListItem
}>()

const displayCoverUrl = computed(() => mangaCoverUrl(props.manga.id, props.manga.coverUrl))

const statusColor = computed(() => {
  switch (props.manga.status) {
    case MangaStatus.Completed: return 'success'
    case MangaStatus.Ongoing: return 'primary'
    case MangaStatus.Hiatus: return 'warning'
    case MangaStatus.Cancelled: return 'error'
    default: {
      const _exhaustive: never = props.manga.status
      void _exhaustive
      return 'neutral'
    }
  }
})
</script>
