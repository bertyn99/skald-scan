<template>
  <UContainer class="py-8 space-y-8">
    <ReaderPageHeader
      title="Discover"
      description="Search titles hosted on this Skald instance"
    />

    <form
      class="flex flex-col sm:flex-row gap-2 max-w-2xl"
      @submit.prevent="doSearch"
    >
      <UInput
        v-model="query"
        icon="i-lucide-search"
        placeholder="Search the Skald catalog..."
        class="flex-1"
        size="lg"
        aria-label="Search manga"
      />
      <ReaderRavenButton
        type="submit"
        color="primary"
        size="lg"
        :loading="searching"
        :disabled="!query.trim()"
        glow
      >
        Search
      </ReaderRavenButton>
    </form>

    <UEmpty
      v-if="!hasSearched"
      icon="i-lucide-search"
      title="Ready when you are"
      description="Type a title, author, or keyword to scan the local archive."
    />

    <div
      v-else-if="searching"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6"
    >
      <USkeleton
        v-for="i in 10"
        :key="i"
        class="aspect-[2/3] rounded-sm"
      />
    </div>

    <UEmpty
      v-else-if="error"
      icon="i-lucide-alert-circle"
      title="Search failed"
      description="Something went wrong. Please try again."
    />

    <UEmpty
      v-else-if="results.length === 0"
      icon="i-lucide-search-x"
      title="No results"
      :description="`Nothing matched “${lastQuery}”.`"
    />

    <div
      v-else
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <ReaderMangaCard
        v-for="result in results"
        :key="result.id"
        :manga="result"
      />
    </div>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'

useSeoMeta({
  title: 'Discover',
  description: 'Search the Skald Scan manga archive by title.',
  ogTitle: 'Discover | Skald Scan',
  ogDescription: 'Search the Skald Scan manga archive by title.'
})

useSchemaOrg([
  defineWebPage({
    name: 'Discover',
    description: 'Search the Skald Scan manga archive by title.'
  }),
  defineBreadcrumb({
    itemListElement: [
      { name: 'Home', item: '/' },
      { name: 'Discover', item: '/search' }
    ]
  })
])

const { language, init } = useReaderLanguage()
await init()

const query = ref('')
const lastQuery = ref('')
const hasSearched = ref(false)
const searching = ref(false)
const error = ref(false)
const results = ref<MangaListItem[]>([])

async function doSearch() {
  const q = query.value.trim()
  if (!q) return

  lastQuery.value = q
  searching.value = true
  error.value = false
  hasSearched.value = true

  try {
    const response = await $fetch<{ manga: MangaListItem[] }>(dashboardApi('/manga'), {
      params: { q, lang: language.value }
    })
    results.value = response.manga
  } catch {
    error.value = true
    results.value = []
  } finally {
    searching.value = false
  }
}
</script>
