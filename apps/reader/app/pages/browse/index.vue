<template>
  <UContainer class="py-4 md:py-8 space-y-6 md:space-y-8">
    <ReaderPageHeader
      overline="Discover"
      title="Browse"
      :description="totalCount > 0
        ? `${totalCount} titles in the archive`
        : 'Browse and search every title on this instance'"
    />

    <div class="flex flex-col gap-4 max-w-2xl">
      <UInput
        v-model="search"
        icon="i-lucide-search"
        size="xl"
        color="neutral"
        variant="subtle"
        placeholder="Search titles..."
        aria-label="Search catalog"
        :ui="{
          root: 'w-full',
          base: 'clip-cut-sm bg-muted ring-default text-highlighted placeholder:text-dimmed focus-visible:ring-primary',
          leadingIcon: 'text-toned',
          trailing: 'pe-2.5'
        }"
      >
        <template #trailing>
          <button
            type="button"
            class="hidden sm:inline-flex items-center gap-0.5 shrink-0"
            aria-label="Open search command palette"
            @click="openSearch"
          >
            <UKbd
              value="meta"
              size="sm"
            />
            <UKbd
              value="K"
              size="sm"
            />
          </button>
        </template>
      </UInput>

      <div class="flex flex-wrap items-center gap-3">
        <span class="font-mono text-[10px] uppercase tracking-widest text-muted">Sort</span>
        <USelect
          v-model="sort"
          :items="sortOptions"
          value-key="value"
          class="w-full sm:w-48"
          aria-label="Sort catalog"
          :ui="{
            base: 'clip-cut-sm bg-muted border-default focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-primary/30'
          }"
        />
      </div>
    </div>

    <div class="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      <ReaderFilterPill
        label="All"
        :active="!selectedCategory"
        @click="onCategory('')"
      />
      <ReaderFilterPill
        v-for="cat in categories"
        :key="cat.slug"
        :label="cat.label"
        :active="selectedCategory === cat.slug"
        @click="onCategory(cat.slug)"
      />
    </div>

    <div
      v-if="pending && mangaList.length === 0"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4"
    >
      <USkeleton
        v-for="i in 12"
        :key="i"
        class="aspect-[2/3] clip-cut-sm"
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
      :title="search || selectedCategory ? 'No matches' : 'Empty archive'"
      :description="search || selectedCategory
        ? 'No manga match your filters. Clear search or try another category.'
        : 'No manga has been added to this catalog yet.'"
      :actions="search
        ? [{ label: 'Propose this title', icon: 'i-lucide-plus', to: `/propose?q=${encodeURIComponent(search)}` }]
        : !selectedCategory
          ? [{ label: 'Back to home', icon: 'i-lucide-home', to: '/' }]
          : undefined"
    />

    <template v-else>
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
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
        <ReaderRavenButton
          variant="outline"
          color="neutral"
          :loading="pending"
          @click="loadMore"
        >
          Load more
        </ReaderRavenButton>
      </div>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'
import { dashboardApi } from '~/utils/dashboardApi'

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

const route = useRoute()
const router = useRouter()
const { language, init } = useReaderLanguage()
const { openSearch } = useSearchCommand()
await init()

const initialCategory = typeof route.query.category === 'string'
  ? route.query.category
  : typeof route.query.genre === 'string'
    ? route.query.genre
    : ''

const { categories, selectedCategory, setCategory } = useCatalogCategoryFilters(initialCategory)

const search = ref(
  typeof route.query.q === 'string' ? route.query.q : ''
)
const sort = ref<'updated' | 'title_asc' | 'title_desc'>('updated')
const listOffset = ref(0)
const mangaList = ref<MangaListItem[]>([])
const totalCount = ref(0)

const sortOptions = [
  { label: 'Recently updated', value: 'updated' as const },
  { label: 'A → Z', value: 'title_asc' as const },
  { label: 'Z → A', value: 'title_desc' as const }
]

const listQuery = computed(() => ({
  q: search.value.trim() || undefined,
  lang: language.value,
  category: selectedCategory.value || undefined,
  sort: sort.value === 'updated' ? undefined : sort.value,
  limit: PAGE_SIZE,
  offset: listOffset.value
}))

const { data: response, pending, error, refresh } = await useFetch<{
  manga: MangaListItem[]
  total: number
}> (dashboardApi('/manga'), {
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

function onCategory(slug: string) {
  if (!setCategory(slug)) return
  router.replace({
    query: {
      ...route.query,
      category: slug || undefined,
      genre: undefined
    }
  })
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

watch(() => route.query.category, (value) => {
  const next = typeof value === 'string' ? value : ''
  if (next !== selectedCategory.value) {
    setCategory(next)
    resetAndRefresh()
  }
})

function loadMore() {
  listOffset.value += PAGE_SIZE
  refresh()
}

function reloadCatalog() {
  resetAndRefresh()
}
</script>
