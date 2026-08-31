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

    <div class="relative z-10 flex flex-col md:flex-row min-h-[12rem] md:min-h-[16rem]">
      <div
        v-if="displayCoverUrl"
        class="hidden md:block relative w-48 lg:w-56 shrink-0 scanline"
      >
        <img
          :src="displayCoverUrl"
          :alt="title"
          class="absolute inset-0 w-full h-full object-cover"
        >
        <div class="cover-grid" />
      </div>

      <div class="flex flex-col justify-center px-6 py-8 md:py-10 md:px-8 flex-1 max-w-3xl">
        <p class="font-mono text-xs text-primary uppercase tracking-[0.2em] mb-2">
          {{ overline || 'Featured' }}
        </p>
        <div class="flex items-start gap-3 flex-wrap mb-2">
          <h2 class="font-display text-3xl md:text-4xl font-bold text-highlighted">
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
          class="text-sm text-muted leading-relaxed mb-5 line-clamp-3 max-w-2xl"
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
