<template>
  <UContainer class="py-8 space-y-6">
    <div class="flex items-center gap-2 text-sm text-muted">
      <NuxtLink
        to="/library"
        class="hover:text-default transition-colors"
      >Library</NuxtLink>
      <UIcon
        name="i-lucide-chevron-right"
        class="w-4 h-4"
      />
      <span class="text-default">{{ mangaData?.title ?? 'Loading...' }}</span>
    </div>

    <div
      v-if="pending"
      class="space-y-6"
    >
      <USkeleton class="h-8 w-64" />
      <USkeleton class="h-64 w-full" />
    </div>

    <div
      v-else-if="error"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-alert-circle"
        class="w-12 h-12 mx-auto mb-4 text-error"
      />
      <p>Failed to load manga.</p>
      <UButton
        variant="outline"
        class="mt-4"
        @click="() => refresh()"
      >
        Retry
      </UButton>
    </div>

    <template v-else-if="mangaData">
      <div class="flex gap-6 flex-col md:flex-row">
        <div class="w-48 h-64 rounded-sm overflow-hidden bg-elevated flex-shrink-0 mx-auto md:mx-0 corners scanline">
          <img
            v-if="displayCoverUrl"
            :src="displayCoverUrl"
            :alt="mangaData.title"
            class="w-full h-full object-cover"
          >
          <div
            v-else
            class="w-full h-full flex items-center justify-center"
          >
            <UIcon
              name="i-lucide-image"
              class="w-10 h-10 text-muted"
            />
          </div>
        </div>

        <div class="flex-1 space-y-3">
          <div class="flex items-start justify-between gap-4">
            <h1 class="text-2xl font-bold">
              {{ mangaData.title }}
            </h1>
            <ReaderStatusBadge
              :status="mangaData.status"
              size="md"
            />
          </div>

          <div
            v-if="mangaData.author"
            class="text-sm text-muted"
          >
            <UIcon
              name="i-lucide-user"
              class="w-4 h-4 inline mr-1"
            />
            {{ mangaData.author }}
            <span v-if="mangaData.artist && mangaData.artist !== mangaData.author">
              &middot; Art: {{ mangaData.artist }}
            </span>
          </div>

          <p
            v-if="mangaData.description"
            class="text-sm text-muted leading-relaxed"
          >
            {{ mangaData.description }}
          </p>

          <div class="flex items-center gap-4 text-xs text-muted">
            <span>{{ mangaData.chapterCount }} chapters</span>
            <span>Updated {{ formatDate(mangaData.updatedAt) }}</span>
          </div>

          <div
            v-if="mangaData.tags"
            class="flex flex-wrap gap-1"
          >
            <UBadge
              v-for="tag in parseTags(mangaData.tags)"
              :key="tag"
              variant="outline"
              color="neutral"
              size="xs"
            >
              {{ tag }}
            </UBadge>
          </div>
        </div>
      </div>

      <USeparator />

      <div class="space-y-3">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-3">
            <div class="w-1 h-5 bg-primary clip-cut-sm" />
            <h2 class="text-lg font-semibold font-display">
              Chapters
            </h2>
          </div>

          <div class="flex items-center gap-2">
            <span class="text-xs text-muted">Language</span>
            <USelect
              :model-value="selectedLanguage"
              :items="languageOptions"
              size="xs"
              class="w-28"
              @update:model-value="onLanguageChange"
            />
          </div>
        </div>

        <UAlert
          v-if="languageFallback"
          color="neutral"
          variant="subtle"
          icon="i-lucide-languages"
          title="Translation unavailable"
          description="No metadata for this language yet — showing English."
        />

        <div
          v-if="filteredChapters.length === 0"
          class="text-center py-8 text-muted"
        >
          <UIcon
            name="i-lucide-list"
            class="w-8 h-8 mx-auto mb-2"
          />
          <p>No chapters available in {{ selectedLanguage.toUpperCase() }} yet.</p>
        </div>

        <div
          v-else
          class="space-y-1"
        >
          <NuxtLink
            v-for="chapter in filteredChapters"
            :key="chapter.id"
            :to="`/read/${mangaData.id}/${chapter.id}`"
            class="flex items-center justify-between px-4 py-3 rounded-sm hover:bg-elevated/50 transition-colors group border-l-2 border-transparent hover:border-primary"
          >
            <div class="flex items-center gap-3">
              <span class="text-sm font-mono text-muted w-8">Ch. {{ chapter.chapterNumber }}</span>
              <span class="text-sm font-medium group-hover:text-primary transition-colors">{{ chapter.title }}</span>
            </div>
            <div class="flex items-center gap-3">
              <ReaderOfflineBadge
                :manga-id="mangaData.id"
                :chapter-id="chapter.id"
              />
              <span class="text-xs text-muted">{{ chapter.pagesCount }} pages</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="xs"
              >{{ chapter.language.toUpperCase() }}</UBadge>
              <ReaderDownloadButton
                :manga-id="mangaData.id"
                :chapter-id="chapter.id"
              />
            </div>
          </NuxtLink>
        </div>
      </div>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'
import { Language } from '@skald-scan/shared'
import { mangaCoverUrl } from '~/utils/mangaCover'

const route = useRoute()
const mangaId = route.params.id as string

useHead({ title: 'Manga — Skald Scan' })

// Reader language resolution. init() runs on mount and may fetch /api/users/me.
const { language: readerLanguage, init: initLanguage, setLanguage } = useReaderLanguage()
await initLanguage()

// Reactive URL ?lang= override; lets users deep-link to a specific language.
const routeLang = computed(() => {
  const v = route.query.lang
  return typeof v === 'string' ? v : null
})

const selectedLanguage = computed<string>(() => routeLang.value ?? readerLanguage.value ?? Language.En)

// Re-fetch when the language changes so the title/description localizes.
const { data: response, pending, error, refresh } = await useFetch<{ manga: MangaFull, chapters: ChapterSummary[] }>(
  () => `/api/proxy/manga/${mangaId}`,
  { query: { lang: selectedLanguage } }
)

const mangaData = computed(() => response.value?.manga)
const displayCoverUrl = computed(() =>
  mangaData.value ? mangaCoverUrl(mangaData.value.id, mangaData.value.coverUrl) : null
)
const chapters = computed(() => response.value?.chapters ?? [])
const languageFallback = computed(() => Boolean(mangaData.value?.languageFallback))

// Show chapters for the selected language when available; otherwise show all.
const filteredChapters = computed(() => {
  const list = [...chapters.value].sort((a, b) => a.chapterNumber - b.chapterNumber)
  const inLang = list.filter(c => c.language === selectedLanguage.value)
  return inLang.length > 0 ? inLang : list
})

const languageOptions = computed(() => {
  const available = new Set<string>(mangaData.value?.availableLanguages ?? [])
  // Always offer the currently-selected language even if no metadata exists yet,
  // plus EN as the canonical fallback.
  available.add(selectedLanguage.value)
  available.add(Language.En)
  return [...available].map(code => ({ label: code.toUpperCase(), value: code }))
})

async function onLanguageChange(next: string): Promise<void> {
  // Persist across sessions (cookie + user profile) and refresh the page data.
  await setLanguage(next)
  await refresh()
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

function parseTags(tags: string | null): string[] {
  if (!tags) return []
  try {
    return JSON.parse(tags)
  } catch {
    return []
  }
}
</script>
