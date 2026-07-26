<template>
  <UContainer class="py-8 space-y-8">
    <ReaderPageHeader
      overline="Library"
      title="Favorites"
      description="Manga you starred and saved for yourself"
    >
      <template
        v-if="loggedIn"
        #actions
      >
        <USelect
          v-model="sort"
          :items="sortOptions"
          value-key="value"
          class="w-full sm:w-44"
          aria-label="Sort favorites"
        />
      </template>
    </ReaderPageHeader>

    <UEmpty
      v-if="!loggedIn"
      icon="i-lucide-star"
      title="Save manga you love"
      description="Sign in to star titles and build your favorites list. The full catalog stays open on Browse."
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' },
        { label: 'Browse catalog', icon: 'i-lucide-compass', color: 'neutral', variant: 'outline', to: '/browse' }
      ]"
    />

    <div
      v-else-if="pending"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <USkeleton
        v-for="i in 8"
        :key="i"
        class="aspect-[2/3] rounded-sm"
      />
    </div>

    <UEmpty
      v-else-if="error"
      icon="i-lucide-alert-circle"
      title="Failed to load favorites"
      description="Could not fetch saved titles. Try again."
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', onClick: loadLibrary }]"
    />

    <UEmpty
      v-else-if="mangaList.length === 0"
      icon="i-lucide-star"
      title="No saved manga yet"
      description="Star titles from the catalog to add them here."
      :actions="[{ label: 'Browse catalog', icon: 'i-lucide-compass', to: '/browse' }]"
    />

    <div
      v-else
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <ReaderMangaCard
        v-for="manga in mangaList"
        :key="manga.id"
        :manga="manga"
      />
    </div>
  </UContainer>
</template>

<script setup lang="ts">
import type { MyLibraryResponse } from '@skald-scan/shared'

useSeoMeta({
  title: 'Favorites',
  description: 'Your starred manga on Skald Scan.',
  ogTitle: 'Favorites | Skald Scan',
  robots: 'noindex, nofollow'
})

const { loggedIn } = useAuthSession()
const { authHeaders } = useAuthedFetch()
const { language, init } = useReaderLanguage()
await init()

const sort = ref<'updated' | 'title_asc' | 'title_desc'>('updated')
const mangaList = ref<MyLibraryResponse['manga']>([])
const pending = ref(false)
const error = ref(false)

const sortOptions = [
  { label: 'Recently saved', value: 'updated' as const },
  { label: 'A → Z', value: 'title_asc' as const },
  { label: 'Z → A', value: 'title_desc' as const }
]

const listQuery = computed(() => ({
  lang: language.value,
  sort: sort.value === 'updated' ? undefined : sort.value
}))

async function loadLibrary() {
  if (!loggedIn.value) {
    return
  }
  pending.value = true
  error.value = false
  try {
    const data = await $fetch<MyLibraryResponse>(dashboardApi('/my-library'), {
      query: listQuery.value,
      headers: authHeaders.value
    })
    mangaList.value = data.manga
  } catch {
    error.value = true
    mangaList.value = []
  } finally {
    pending.value = false
  }
}

watch([loggedIn, sort, language], () => {
  loadLibrary()
}, { immediate: true })
</script>
