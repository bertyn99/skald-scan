<template>
  <div>
    <div
      v-if="manga.author"
      class="text-sm text-muted mb-3"
    >
      <UIcon
        name="i-lucide-user"
        class="size-4 inline mr-1 align-text-bottom"
      />
      {{ manga.author }}
      <span v-if="manga.artist && manga.artist !== manga.author">
        · Art: {{ manga.artist }}
      </span>
    </div>

    <p
      v-if="manga.description"
      class="text-sm text-toned leading-relaxed mb-4 whitespace-pre-line"
    >
      {{ manga.description }}
    </p>
    <p
      v-else
      class="text-sm text-muted italic mb-4"
    >
      No synopsis available from linked sources.
    </p>

    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted tabular-nums mb-4">
      <span>{{ manga.chapterCount }} chapters</span>
      <span>Added {{ formatDate(manga.createdAt) }}</span>
      <span>Updated {{ formatDate(manga.updatedAt) }}</span>
      <a
        v-if="manga.mangaDexId"
        :href="`https://mangadex.org/title/${manga.mangaDexId}`"
        target="_blank"
        rel="noopener noreferrer"
        class="text-primary hover:underline inline-flex items-center gap-1"
      >
        <UIcon
          name="i-lucide-external-link"
          class="size-3"
        />
        MangaDex
      </a>
      <span v-if="syncInfo?.lastSyncedAt">
        Last synced {{ formatDate(syncInfo.lastSyncedAt) }}
      </span>
    </div>

    <div
      v-if="manga.tags"
      class="flex flex-wrap gap-1.5"
    >
      <UBadge
        v-for="tag in parseTags(manga.tags)"
        :key="tag"
        variant="outline"
        color="neutral"
        size="xs"
      >
        {{ tag }}
      </UBadge>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MangaFull, MangaSyncInfo } from '@skald-scan/shared'

defineProps<{
  manga: MangaFull
  syncInfo: MangaSyncInfo | null
}>()

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

function parseTags(tags: string | null): string[] {
  if (!tags) return []
  try {
    return JSON.parse(tags)
  } catch {
    return tags.split(',').map(t => t.trim()).filter(Boolean)
  }
}
</script>
