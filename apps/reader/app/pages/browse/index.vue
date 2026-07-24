<template>
  <UContainer class="py-8 space-y-8">
    <ReaderPageHeader
      title="Catalog"
      :description="totalCount > 0
        ? `Browse every title on this instance · ${totalCount} total`
        : 'Browse every title on this instance'"
    >
      <template #actions>
        <USelect
          v-model="sort"
          :items="sortOptions"
          value-key="value"
          class="w-full sm:w-44"
          aria-label="Sort catalog"
        />
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search catalog..."
          class="w-full sm:max-w-xs"
          aria-label="Search catalog"
        />
      </template>
    </ReaderPageHeader>

    <div
      v-if="genres.length > 0"
      class="space-y-3"
    >
      <p class="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
        Genres
      </p>
      <div class="flex flex-wrap gap-2">
        <ReaderFilterPill
          label="All"
          :active="!selectedGenre"
          @click="setGenre('')"
        />
        <ReaderFilterPill
          v-for="genre in genres"
          :key="genre"
          :label="genre"
          :active="selectedGenre === genre"
          @click="setGenre(genre)"
        />
      </div>
    </div>

    <div
      v-if="pending && mangaList.length === 0"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <USkeleton
        v-for="i in 12"
        :key="i"
        class="aspect-[2/3] rounded-sm"
      />
    </div>

    <UEmpty
      v-else-if="error"
      icon="i-lucide-alert-circle"
      title="Failed to load catalog"
      description="The archive could not be reached. Try again in a moment."
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'primary', onClick: () => reloadCatalog() }]"
    />

    <UEmpty
      v-else-if="mangaList.length === 0"
      icon="i-lucide-book-open"
      :title="search || selectedGenre ? 'No matches' : 'Empty archive'"
      :description="search || selectedGenre
        ? 'No manga match your filters. Clear search or try another genre.'
        : 'No manga has been added to this catalog yet.'"
      :actions="!search && !selectedGenre
        ? [{ label: 'Back to home', icon: 'i-lucide-home', to: '/' }]
        : undefined"
    />

    <template v-else>
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
        <ReaderMangaCard
          v-for="manga in mangaList"
          :key="manga.id"
          :manga="manga"
        />
      </div>

      <div
        v-if="canLoadMore"
        class="flex justify-center pt-4"
      >
        <UButton
          variant="outline"
          color="neutral"
          :loading="pending"
          @click="loadMore"
        >
          Load more
        </UButton>
      </div>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaGenresResponse, MangaListItem } from '@skald-scan/shared'

useSeoMeta({
  title: 'Catalog',
  description: 'Browse every title in the Skald Scan archive. Filter by genre and sort by recent updates or title.',
  ogTitle: 'Catalog | Skald Scan',
  ogDescription: 'Browse every title in the Skald Scan archive. Filter by genre and sort by recent updates or title.'
})

useSchemaOrg([
  defineWebPage({
    name: 'Catalog',
    description: 'Browse every title in the Skald Scan archive.'
  }),
  defineBreadcrumb({
    itemListElement: [
      { name: 'Home', item: '/' },
      { name: 'Catalog', item: '/browse' }
    ]
  })
])

const PAGE_SIZE = 48

const { language, init } = useReaderLanguage()
await init()

const search = ref('')
const selectedGenre = ref('')
const sort = ref<'updated' | 'title_asc' | 'title_desc'>('updated')
const listOffset = ref(0)
const mangaList = ref<MangaListItem[]>([])
const totalCount = ref(0)

const sortOptions = [
  { label: 'Recently updated', value: 'updated' as const },
  { label: 'A → Z', value: 'title_asc' as const },
  { label: 'Z → A', value: 'title_desc' as const }
]

const { data: genresData } = await useFetch<MangaGenresResponse>('/api/proxy/manga/genres')
const genres = computed(() => genresData.value?.genres ?? [])

const listQuery = computed(() => ({
  q: search.value.trim() || undefined,
  lang: language.value,
  genre: selectedGenre.value || undefined,
  sort: sort.value === 'updated' ? undefined : sort.value,
  limit: PAGE_SIZE,
  offset: listOffset.value
}))

const { data: response, pending, error, refresh } = await useFetch<{
  manga: MangaListItem[]
  total: number
}>('/api/proxy/manga', {
  query: listQuery,
  watch: [listQuery]
})

watch(response, (value) => {
  if (!value) {
    return
  }

  totalCount.value = value.total ?? value.manga.length

  if (listOffset.value === 0) {
    mangaList.value = value.manga
  } else {
    mangaList.value = [...mangaList.value, ...value.manga]
  }
}, { immediate: true })

const canLoadMore = computed(() => mangaList.value.length < totalCount.value)

function resetAndRefresh() {
  listOffset.value = 0
  mangaList.value = []
  return refresh()
}

function setGenre(genre: string) {
  if (selectedGenre.value === genre) {
    return
  }
  selectedGenre.value = genre
  resetAndRefresh()
}

watch(sort, () => {
  resetAndRefresh()
})

watch(language, () => {
  resetAndRefresh()
})

const debouncedSearch = useDebounceFn(() => {
  resetAndRefresh()
}, 300)

watch(search, () => {
  debouncedSearch()
})

function loadMore() {
  listOffset.value += PAGE_SIZE
  refresh()
}

function reloadCatalog() {
  resetAndRefresh()
}
</script>
