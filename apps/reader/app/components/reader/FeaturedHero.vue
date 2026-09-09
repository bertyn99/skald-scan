<script setup lang="ts">
import type { MangaStatus } from '@skald-scan/shared'

const props = defineProps<{
  mangaId: string
  title: string
  coverUrl: string | null
  description?: string | null
  status?: MangaStatus
  continueTo?: string
  detailsTo?: string
  continueLabel?: string
  overline?: string
}>()

const displayCoverUrl = computed(() => mangaCoverUrl(props.mangaId, props.coverUrl))
const detailsHref = computed(() => props.detailsTo ?? `/manga/${props.mangaId}`)
</script>

<template>
  <section class="relative overflow-hidden clip-cut bg-elevated ring ring-default">
    <div class="absolute inset-0 bg-gradient-to-br from-primary/20 via-elevated to-default" />
    <div class="absolute inset-0 dot-grid opacity-40" />

    <div class="relative z-10 flex flex-row items-stretch min-h-[10rem] md:min-h-[16rem]">
      <div
        v-if="displayCoverUrl"
        class="relative w-24 sm:w-32 md:w-48 lg:w-56 shrink-0 overflow-hidden bg-hud scanline"
      >
        <img
          :src="displayCoverUrl"
          :alt="title"
          class="absolute inset-0 w-full h-full object-cover"
        >
        <div class="cover-grid" />
      </div>

      <div class="flex flex-col justify-center px-4 py-4 sm:px-6 md:py-10 md:px-8 flex-1 min-w-0 max-w-3xl">
        <p class="font-mono text-xs text-primary uppercase tracking-[0.2em] mb-2">
          {{ overline || 'Featured' }}
        </p>
        <div class="flex items-start gap-3 flex-wrap mb-2">
          <h2 class="font-display text-xl sm:text-3xl md:text-4xl font-bold text-highlighted">
            {{ title }}
          </h2>
          <ReaderStatusBadge
            v-if="status"
            :status="status"
            size="sm"
          />
        </div>
        <p
          v-if="description"
          class="text-sm text-muted leading-relaxed mb-4 md:mb-5 line-clamp-2 md:line-clamp-3 max-w-2xl"
        >
          {{ description }}
        </p>
        <div class="flex flex-wrap gap-3">
          <ReaderRavenButton
            v-if="continueTo"
            :to="continueTo"
            color="primary"
            glow
            icon="i-lucide-book-open"
          >
            {{ continueLabel ?? 'Start reading' }}
          </ReaderRavenButton>
          <ReaderRavenButton
            :to="detailsHref"
            color="neutral"
            variant="outline"
            icon="i-lucide-info"
          >
            Details
          </ReaderRavenButton>
        </div>
      </div>
    </div>
  </section>
</template>
