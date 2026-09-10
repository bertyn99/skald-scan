<script setup lang="ts">
import type { MangaFull } from '@skald-scan/shared'

defineProps<{
  manga: MangaFull
  displayCoverUrl: string | null
  displayTitle: string
  loggedIn: boolean
  savedInLibrary: boolean
  savingLibrary: boolean
  continueTo?: string
  continueLabel?: string
  signInRedirect: string
}>()

const emit = defineEmits<{
  toggleLibrary: []
  report: []
}>()

function parseTags(tags: string | null): string[] {
  if (!tags) return []
  try {
    return JSON.parse(tags)
  } catch {
    return []
  }
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}
</script>

<template>
  <div class="clip-cut overflow-hidden bg-elevated ring ring-default">
    <div class="grid grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)] items-stretch">
      <div class="relative aspect-[3/4] min-h-64 sm:min-h-80 md:aspect-auto overflow-hidden bg-hud border-b md:border-b-0 md:border-r border-default scanline">
        <img
          v-if="displayCoverUrl"
          :src="displayCoverUrl"
          :alt="displayTitle"
          class="absolute inset-0 size-full object-cover"
        >
        <div
          v-else
          class="absolute inset-0 flex items-center justify-center dot-grid text-primary/20"
        >
          <UIcon
            name="i-lucide-image"
            class="w-10 h-10"
          />
        </div>
        <div class="cover-grid" />
      </div>

      <div class="min-w-0 p-4 sm:p-6 md:p-8 space-y-5">
        <div class="flex flex-wrap gap-2">
          <ReaderStatusBadge
            :status="manga.status"
            size="sm"
          />
          <UBadge
            v-for="tag in parseTags(manga.tags).slice(0, 4)"
            :key="tag"
            variant="outline"
            color="neutral"
            size="xs"
            class="font-mono uppercase"
          >
            {{ tag }}
          </UBadge>
        </div>

        <div class="flex items-start justify-between gap-4 flex-wrap">
          <div class="space-y-2 min-w-0">
            <h1 class="font-display text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-highlighted">
              {{ displayTitle }}
            </h1>
            <div
              v-if="manga.author"
              class="text-sm text-muted"
            >
              <UIcon
                name="i-lucide-user"
                class="w-4 h-4 inline mr-1"
              />
              {{ manga.author }}
              <span v-if="manga.artist && manga.artist !== manga.author">
                · Art: {{ manga.artist }}
              </span>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <ReaderLikeButton :manga-id="manga.id" />
            <UButton
              v-if="loggedIn"
              icon="i-lucide-star"
              :color="savedInLibrary ? 'primary' : 'neutral'"
              :variant="savedInLibrary ? 'solid' : 'outline'"
              square
              :loading="savingLibrary"
              :aria-label="savedInLibrary ? 'Remove from Library' : 'Add to Library'"
              @click="emit('toggleLibrary')"
            />
            <UButton
              v-else
              icon="i-lucide-star"
              variant="outline"
              color="neutral"
              square
              aria-label="Sign in to save to Library"
              :to="signInRedirect"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 font-mono text-xs uppercase tracking-wide text-muted">
          <span>{{ manga.chapterCount }} chapters</span>
          <span class="text-toned">·</span>
          <span>Updated {{ formatDate(manga.updatedAt) }}</span>
        </div>

        <p
          v-if="manga.description"
          class="text-sm text-muted leading-relaxed max-w-xl"
        >
          {{ manga.description }}
        </p>

        <div class="flex flex-wrap gap-3">
          <ReaderRavenButton
            v-if="continueTo"
            :to="continueTo"
            color="primary"
            icon="i-lucide-book-open"
            glow
            class="w-full sm:w-auto"
          >
            {{ continueLabel ?? 'Start reading' }}
          </ReaderRavenButton>
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-flag"
            class="font-mono uppercase tracking-wider text-xs"
            @click="emit('report')"
          >
            Report a problem
          </UButton>
        </div>
      </div>
    </div>
  </div>
</template>
