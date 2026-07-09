<template>
  <UContainer class="py-8 space-y-6">
    <div class="flex items-center gap-3">
      <div class="w-1 h-6 bg-primary clip-cut-sm" />
      <h1 class="text-2xl font-bold font-display">
        Discover manga
      </h1>
    </div>

    <div class="flex gap-2">
      <UButton
        :color="searchMode === 'library' ? 'primary' : 'neutral'"
        :variant="searchMode === 'library' ? 'solid' : 'outline'"
        icon="i-lucide-library"
        size="sm"
        active-class="text-primary"
        @click="switchMode('library')"
      >
        Library
      </UButton>
      <UButton
        :color="searchMode === 'mangadex' ? 'primary' : 'neutral'"
        :variant="searchMode === 'mangadex' ? 'solid' : 'outline'"
        icon="i-lucide-globe"
        size="sm"
        active-class="text-primary"
        @click="switchMode('mangadex')"
      >
        MangaDex
      </UButton>
    </div>

    <form
      class="flex gap-2"
      @submit.prevent="doSearch"
    >
      <UInput
        v-model="query"
        icon="i-lucide-search"
        :placeholder="searchMode === 'library' ? 'Search the Skald catalog...' : 'Search MangaDex by title...'"
        class="flex-1 max-w-lg"
        size="lg"
      />
      <UButton
        type="submit"
        color="primary"
        :loading="searching"
        :disabled="!query.trim()"
      >
        Search
      </UButton>
    </form>

    <div
      v-if="!hasSearched"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-search"
        class="w-12 h-12 mx-auto mb-4"
      />
      <p v-if="searchMode === 'library'">
        Search titles hosted on this Skald instance.
      </p>
      <p v-else>
        Search millions of titles on MangaDex and import them to your library.
      </p>
    </div>

    <div
      v-else-if="searching"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6"
    >
      <USkeleton
        v-for="i in 10"
        :key="i"
        class="aspect-[3/4] rounded-sm"
      />
    </div>

    <div
      v-else-if="error"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-alert-circle"
        class="w-12 h-12 mx-auto mb-4 text-error"
      />
      <p>Search failed. Please try again.</p>
    </div>

    <div
      v-else-if="results.length === 0"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-search-x"
        class="w-12 h-12 mx-auto mb-4"
      />
      <p>No results found for "{{ lastQuery }}".</p>
    </div>

    <!-- Library mode: MangaCard grid -->
    <div
      v-else-if="searchMode === 'library'"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <ReaderMangaCard
        v-for="result in libraryResults"
        :key="result.id"
        :manga="result"
      />
    </div>

    <!-- MangaDex mode: SearchResultCard grid -->
    <div
      v-else
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
    >
      <ReaderSearchResultCard
        v-for="result in mangadexResults"
        :key="result.id"
        :result="result"
      />
    </div>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'

useHead({ title: 'Discover — Skald Scan' })

const { language, init } = useReaderLanguage()
await init()

type SearchMode = 'library' | 'mangadex'

interface MangaDexSearchItem {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  author: string | null
  status: string | null
  tags: string[]
}

const query = ref('')
const lastQuery = ref('')
const hasSearched = ref(false)
const searching = ref(false)
const error = ref(false)
const searchMode = ref<SearchMode>('library')
const libraryResults = ref<MangaListItem[]>([])
const mangadexResults = ref<MangaDexSearchItem[]>([])

const results = computed(() =>
  searchMode.value === 'library' ? libraryResults.value : mangadexResults.value
)

function switchMode(mode: SearchMode) {
  if (searchMode.value === mode) return
  searchMode.value = mode
  hasSearched.value = false
  libraryResults.value = []
  mangadexResults.value = []
  error.value = false
}

async function doSearch() {
  const q = query.value.trim()
  if (!q) return

  lastQuery.value = q
  searching.value = true
  error.value = false
  hasSearched.value = true

  try {
    if (searchMode.value === 'library') {
      const response = await $fetch<{ manga: MangaListItem[] }>(dashboardApi('/manga'), {
        params: { q, lang: language.value }
      })
      libraryResults.value = response.manga
    } else {
      mangadexResults.value = await $fetch<MangaDexSearchItem[]>('/api/mangadex/search', {
        params: { q }
      })
    }
  } catch {
    error.value = true
    libraryResults.value = []
    mangadexResults.value = []
  } finally {
    searching.value = false
  }
}
</script>
