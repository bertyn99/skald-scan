<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import type { MangaListItem } from '@skald-scan/shared'
import { refDebounced } from '@vueuse/core'

const { searchOpen, closeSearch } = useSearchCommand()
const { language, init } = useReaderLanguage()

await init()

const searchTerm = ref('')
const debouncedTerm = refDebounced(searchTerm, 250)
const loading = ref(false)
const results = ref<MangaListItem[]>([])

const groups = computed<CommandPaletteGroup[]>(() => {
  if (!debouncedTerm.value.trim()) {
    return [{
      id: 'hint',
      label: 'Search',
      ignoreFilter: true,
      items: [{
        label: 'Type to search the catalog',
        icon: 'i-lucide-search',
        disabled: true
      }]
    }]
  }

  if (loading.value) {
    return [{
      id: 'loading',
      ignoreFilter: true,
      items: [{
        label: 'Searching…',
        icon: 'i-lucide-loader-circle',
        loading: true
      }]
    }]
  }

  if (results.value.length === 0) {
    const q = debouncedTerm.value.trim()
    return [{
      id: 'empty',
      ignoreFilter: true,
      items: [
        {
          label: `No results for “${q}”`,
          icon: 'i-lucide-search-x',
          disabled: true
        },
        {
          label: 'Propose this title',
          icon: 'i-lucide-plus',
          onSelect: () => {
            closeSearch()
            navigateTo({ path: '/propose', query: { q } })
          }
        }
      ]
    }]
  }

  return [{
    id: 'manga',
    label: 'Titles',
    ignoreFilter: true,
    items: results.value.map((manga): CommandPaletteItem => ({
      label: manga.title,
      suffix: `${manga.chapterCount} ch`,
      icon: 'i-lucide-book-open',
      onSelect: () => {
        closeSearch()
        navigateTo(`/manga/${manga.id}`)
      }
    }))
  }]
})

watch(debouncedTerm, async (term) => {
  const q = term.trim()
  if (!q) {
    results.value = []
    loading.value = false
    return
  }

  loading.value = true
  try {
    const response = await $fetch<{ manga: MangaListItem[] }>(dashboardApi('/manga') as '/api/manga', {
      query: { q, lang: language.value, limit: 12 }
    })
    results.value = response.manga
  } catch {
    results.value = []
  } finally {
    loading.value = false
  }
})

watch(searchOpen, (open) => {
  if (!open) {
    searchTerm.value = ''
    results.value = []
    loading.value = false
  }
})

function onSelect(item: CommandPaletteItem | CommandPaletteItem[]) {
  const selected = Array.isArray(item) ? item[0] : item
  if (!selected || selected.disabled || selected.loading) {
    return
  }
  selected.onSelect?.(new Event('select'))
}
</script>

<template>
  <UModal
    v-model:open="searchOpen"
    :ui="{ content: 'sm:max-w-xl p-0' }"
  >
    <template #content>
      <UCommandPalette
        v-model:search-term="searchTerm"
        :groups="groups"
        placeholder="Search titles, authors…"
        :loading="loading"
        close
        class="min-h-80"
        @update:model-value="onSelect"
        @update:open="(value) => { if (!value) closeSearch() }"
      />
    </template>
  </UModal>
</template>
