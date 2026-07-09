<template>
  <UContainer class="py-8 space-y-6">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-3">
        <div class="w-1 h-6 bg-primary clip-cut-sm" />
        <h1 class="text-2xl font-bold font-display">
          Library
        </h1>
      </div>
      <UInput
        v-model="search"
        icon="i-lucide-search"
        placeholder="Search manga..."
        class="max-w-xs"
        @update:model-value="debouncedRefresh"
      />
    </div>

    <div
      v-if="pending"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <USkeleton
        v-for="i in 12"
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
      <p>Failed to load library.</p>
      <UButton
        variant="outline"
        class="mt-4"
        @click="() => refresh()"
      >
        Retry
      </UButton>
    </div>

    <div
      v-else-if="mangaList.length === 0"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-book-open"
        class="w-12 h-12 mx-auto mb-4"
      />
      <p v-if="search">
        No results for "{{ search }}".
      </p>
      <p v-else>
        No manga has been added to this library yet.
      </p>
      <UButton
        v-if="!search"
        to="/"
        class="mt-4"
        icon="i-lucide-home"
      >
        Back to home
      </UButton>
    </div>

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
import type { MangaListItem } from '@skald-scan/shared'

useHead({ title: 'Library — Skald Scan' })

const { language, init } = useReaderLanguage()
await init()

const search = ref('')

const { data: response, pending, error, refresh } = await useFetch<{ manga: MangaListItem[] }>('/api/proxy/manga', {
  query: computed(() => ({
    q: search.value || undefined,
    lang: language.value
  }))
})

const mangaList = computed(() => response.value?.manga ?? [])

let timer: ReturnType<typeof setTimeout> | null = null
function debouncedRefresh() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => refresh(), 300)
}
</script>
