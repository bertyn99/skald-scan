<template>
  <UPage>
    <UPageHeader
      title="Import Manga"
      description="Search across 13 manga sources and import titles into your library."
      :links="[{ label: 'View library', icon: 'i-lucide-library', to: '/admin/library', color: 'neutral', variant: 'outline' }]"
    />

    <UPageBody class="space-y-6">
      <form
        class="flex flex-col sm:flex-row gap-3"
        @submit.prevent="doSearch"
      >
        <UInput
          v-model="query"
          icon="i-lucide-search"
          placeholder="Search by title..."
          class="flex-1 sm:max-w-lg"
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

      <div class="flex items-center gap-2 text-xs text-muted">
        <span>Import languages:</span>
        <USelectMenu
          v-model="importLanguages"
          :items="languageItems"
          multiple
          value-key="value"
          label-key="label"
          class="w-64"
        />
        <span class="text-toned">Defaults to EN/FR/ES/PT when empty.</span>
      </div>

      <UAlert
        v-if="importStatus"
        :color="importStatus.error ? 'error' : importStatus.progress ? 'info' : 'success'"
        variant="subtle"
        :icon="importStatus.error ? 'i-lucide-alert-circle' : importStatus.progress ? 'i-lucide-loader-2' : 'i-lucide-check-circle'"
        :title="importStatus.title"
        :description="importStatus.message"
        :ui="{ icon: importStatus.progress ? 'animate-spin' : undefined }"
        :actions="importStatus.libraryLink ? [{ label: 'Open manga', to: importStatus.libraryLink, color: 'neutral', variant: 'outline' }] : undefined"
      />

      <UEmpty
        v-if="!hasSearched"
        icon="i-lucide-download"
        title="Search Manga"
        description="Find a series across 13 sources, then import it to sync metadata and chapters."
        variant="subtle"
      />

      <div
        v-else-if="searching"
        class="space-y-8"
      >
        <div
          v-for="i in 3"
          :key="i"
          class="space-y-3"
        >
          <USkeleton class="h-5 w-48" />
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <USkeleton
              v-for="j in 3"
              :key="j"
              class="h-32 rounded-lg"
            />
          </div>
        </div>
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-alert-circle"
        title="Search failed"
        :description="searchErrorMessage || 'Could not reach the sources API. Check your connection and try again.'"
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => doSearch() }]"
      />

      <UEmpty
        v-else-if="totalResults === 0 && !hasAnyError"
        icon="i-lucide-search-x"
        title="No results"
        :description="`No manga found for '${lastQuery}'.`"
        variant="subtle"
      />

      <div
        v-else
        class="space-y-6"
      >
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <p class="text-sm text-muted">
            {{ totalResults }} result{{ totalResults === 1 ? '' : 's' }}
            <span v-if="groups.length > 0"> · {{ groups.length }} series group{{ groups.length === 1 ? '' : 's' }}</span>
          </p>
          <UFieldGroup size="xs">
            <UButton
              :color="viewMode === 'grouped' ? 'primary' : 'neutral'"
              :variant="viewMode === 'grouped' ? 'solid' : 'outline'"
              icon="i-lucide-layers"
              @click="viewMode = 'grouped'"
            >
              By series
            </UButton>
            <UButton
              :color="viewMode === 'source' ? 'primary' : 'neutral'"
              :variant="viewMode === 'source' ? 'solid' : 'outline'"
              icon="i-lucide-database"
              @click="viewMode = 'source'"
            >
              By source
            </UButton>
          </UFieldGroup>
        </div>

        <div
          v-if="viewMode === 'grouped'"
          class="space-y-6"
        >
          <UCard
            v-for="(group, groupIndex) in displayedGroups"
            :key="group.matchKey ?? group.metadataMatchKey ?? groupIndex"
            variant="subtle"
            :ui="{ body: 'p-4 space-y-4' }"
          >
            <div class="space-y-1">
              <h3 class="text-base font-semibold leading-snug">
                {{ group.originalTitle ?? group.entries[0]?.title }}
              </h3>
              <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span v-if="group.author">{{ group.author }}</span>
                <span v-if="group.author && group.startYear">·</span>
                <span v-if="group.startYear">{{ group.startYear }}</span>
                <UBadge
                  v-if="group.originalLang"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  {{ group.originalLang }}
                </UBadge>
                <UBadge
                  v-if="group.entries.length > 1"
                  color="primary"
                  variant="subtle"
                  size="xs"
                >
                  {{ group.entries.length }} sources
                </UBadge>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div
                v-for="entry in group.entries"
                :key="`${entry.sourceId}-${entry.id}`"
                class="flex gap-3 rounded-lg border border-default p-3"
              >
                <AdminImportCoverImage
                  :cover-url="entry.coverUrl"
                  :alt="entry.title"
                  size="sm"
                />

                <div class="min-w-0 flex-1 space-y-2">
                  <div>
                    <p class="text-sm font-medium leading-snug line-clamp-2">
                      {{ entry.title }}
                    </p>
                    <div class="flex flex-wrap items-center gap-1.5 mt-1">
                      <UBadge
                        color="neutral"
                        variant="subtle"
                        size="xs"
                      >
                        {{ entry.sourceName }}
                      </UBadge>
                      <span
                        v-if="entry.chapterCount != null"
                        class="text-xs text-muted"
                      >
                        {{ entry.chapterCount }} ch.
                      </span>
                    </div>
                    <p
                      v-if="entry.availableLocales.length > 0"
                      class="text-xs text-toned mt-1"
                    >
                      {{ entry.availableLocales.join(', ') }}
                    </p>
                  </div>

                  <UButton
                    size="xs"
                    color="primary"
                    variant="outline"
                    icon="i-lucide-download"
                    :loading="importingKey === `${entry.sourceId}:${entry.id}`"
                    :disabled="!!importingKey"
                    @click="triggerImport(entry, entry.sourceId)"
                  >
                    Import
                  </UButton>
                </div>
              </div>
            </div>
          </UCard>
        </div>

        <div
          v-else
          class="space-y-8"
        >
        <div
          v-for="batch in displayedBatches"
          :key="batch.sourceId"
          class="space-y-3"
        >
          <div class="flex items-center gap-2 flex-wrap">
            <UBadge
              color="neutral"
              variant="subtle"
            >
              {{ batch.sourceName }}
            </UBadge>
            <template v-if="batch.error">
              <UBadge
                color="error"
                variant="subtle"
                icon="i-lucide-alert-triangle"
              >
                Error
              </UBadge>
              <span class="text-xs text-muted">{{ batch.error }}</span>
            </template>
            <span
              v-else
              class="text-xs text-muted"
            >
              {{ batch.results.length }} result{{ batch.results.length === 1 ? '' : 's' }} · {{ batch.durationMs }}ms
            </span>
          </div>

          <div
            v-if="batch.results.length > 0"
            class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <UCard
              v-for="result in batch.results"
              :key="`${batch.sourceId}-${result.id}`"
              variant="subtle"
              :ui="{ body: 'p-4' }"
            >
              <div class="flex gap-3">
                <AdminImportCoverImage
                  :cover-url="result.coverUrl"
                  :alt="result.title"
                />

                <div class="min-w-0 flex-1 space-y-2">
                  <div>
                    <h3 class="text-sm font-semibold leading-snug line-clamp-2">
                      {{ result.title }}
                    </h3>
                    <p
                      v-if="result.status"
                      class="text-xs text-muted mt-1 capitalize"
                    >
                      {{ result.status }}
                    </p>
                  </div>

                  <p
                    v-if="result.description"
                    class="text-xs text-toned line-clamp-2"
                  >
                    {{ result.description }}
                  </p>

                  <UButton
                    size="xs"
                    color="primary"
                    variant="outline"
                    icon="i-lucide-download"
                    :loading="importingKey === `${batch.sourceId}:${result.id}`"
                    :disabled="!!importingKey"
                    @click="triggerImport(result, batch.sourceId)"
                  >
                    {{ importingKey === `${batch.sourceId}:${result.id}` ? 'Importing...' : 'Import' }}
                  </UButton>
                </div>
              </div>
            </UCard>
          </div>
        </div>
        </div>

        <div
          v-if="hasMoreResults"
          ref="loadMoreSentinel"
          class="flex justify-center py-6"
        >
          <UIcon
            name="i-lucide-loader-2"
            class="size-5 text-muted animate-spin"
          />
        </div>
      </div>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import type { FetchError } from 'ofetch'
import { Language } from '@skald-scan/shared'
import type { MangaStatus } from '@skald-scan/shared'

definePageMeta({ layout: 'admin', middleware: 'admin' })

useHead({ title: 'Import — Skald Scan Dashboard' })

const toast = useToast()

type LanguageItem = { label: string, value: string }

const LANGUAGE_LABELS: Record<string, string> = {
  'en': 'English',
  'fr': 'Français',
  'es': 'Español',
  'es-la': 'Español (LATAM)',
  'pt': 'Português',
  'pt-br': 'Português (BR)',
  'ja': '日本語',
  'ko': '한국어',
  'zh': '中文',
  'de': 'Deutsch',
  'it': 'Italiano',
  'ru': 'Русский'
}

const languageItems: LanguageItem[] = (Object.values(Language) as string[]).map(code => ({
  label: LANGUAGE_LABELS[code] ?? code.toUpperCase(),
  value: code
}))
// value-key="value" means v-model receives string[] (codes) directly.
// Empty array means "use DEFAULT_LANGUAGES" on the server side.
const importLanguages = ref<string[]>([])

// Mirrors SourceSearchResult from @skald-scan/sources (server-side type, not browser-compatible).
interface SourceSearchResult {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  status: MangaStatus | null
  tags: string[]
  chapterCount?: number | null
  localeTitles?: Record<string, string>
  author?: string | null
  startYear?: number | null
}

interface EnrichedSearchResult extends SourceSearchResult {
  sourceId: string
  sourceName: string
  originalTitle: string | null
  originalLang: string | null
  availableLocales: string[]
  matchKey: string | null
  metadataMatchKey: string | null
  chapterCount: number | null
  author: string | null
  startYear: number | null
}

interface MangaSearchGroup {
  matchKey: string | null
  metadataMatchKey: string | null
  originalTitle: string | null
  originalLang: string | null
  author: string | null
  startYear: number | null
  entries: EnrichedSearchResult[]
}

interface SourceSearchResponse {
  batches: SourceSearchBatch[]
  groups: MangaSearchGroup[]
}

interface SourceSearchBatch {
  sourceId: string
  sourceName: string
  durationMs: number
  results: SourceSearchResult[]
  error?: string
}

// API response shape from /api/sources/import. Manga is added to the library immediately;
// background jobs enrich metadata and download chapters.
interface SourceImportResponse {
  jobId: string
  mangaId: string
  asyncImport: true
}

const query = ref('')
const lastQuery = ref('')
const hasSearched = ref(false)
const searching = ref(false)
const error = ref(false)
const searchErrorMessage = ref<string | null>(null)
const viewMode = ref<'grouped' | 'source'>('grouped')
const results = ref<SourceSearchBatch[]>([])
const groups = ref<MangaSearchGroup[]>([])
const importingKey = ref<string | null>(null)
const importStatus = ref<{
  title: string
  message: string
  error: boolean
  progress?: boolean
  libraryLink?: string
} | null>(null)

const totalResults = computed(() =>
  results.value.reduce((sum, batch) => sum + batch.results.length, 0)
    || groups.value.reduce((sum, group) => sum + group.entries.length, 0)
)
const hasAnyError = computed(() =>
  results.value.some(batch => batch.error)
)

const RESULTS_PAGE_SIZE = 12
const visibleCount = ref(RESULTS_PAGE_SIZE)
const loadMoreSentinel = ref<HTMLElement | null>(null)

const groupedEntryCount = computed(() =>
  groups.value.reduce((sum, group) => sum + group.entries.length, 0)
)

const displayedGroups = computed(() => {
  let remaining = visibleCount.value
  const output: MangaSearchGroup[] = []

  for (const group of groups.value) {
    if (remaining <= 0) {
      break
    }

    if (group.entries.length <= remaining) {
      output.push(group)
      remaining -= group.entries.length
      continue
    }

    output.push({
      ...group,
      entries: group.entries.slice(0, remaining)
    })
    remaining = 0
  }

  return output
})

const displayedBatches = computed(() => {
  let remaining = visibleCount.value
  const output: SourceSearchBatch[] = []

  for (const batch of results.value) {
    if (remaining <= 0) {
      break
    }

    if (batch.results.length <= remaining) {
      output.push(batch)
      remaining -= batch.results.length
      continue
    }

    output.push({
      ...batch,
      results: batch.results.slice(0, remaining)
    })
    remaining = 0
  }

  return output
})

const totalVisibleItems = computed(() =>
  viewMode.value === 'grouped' ? groupedEntryCount.value : totalResults.value
)

const hasMoreResults = computed(() =>
  visibleCount.value < totalVisibleItems.value
)

function loadMoreResults() {
  if (!hasMoreResults.value) {
    return
  }

  visibleCount.value = Math.min(
    visibleCount.value + RESULTS_PAGE_SIZE,
    totalVisibleItems.value
  )
}

watch(viewMode, () => {
  visibleCount.value = RESULTS_PAGE_SIZE
})

let loadMoreObserver: IntersectionObserver | null = null

onMounted(() => {
  loadMoreObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some(entry => entry.isIntersecting)) {
        loadMoreResults()
      }
    },
    { rootMargin: '240px 0px' }
  )
})

watch(loadMoreSentinel, (element, _, onCleanup) => {
  if (!loadMoreObserver) {
    return
  }

  if (element) {
    loadMoreObserver.observe(element)
    onCleanup(() => loadMoreObserver?.unobserve(element))
  }
})

async function doSearch() {
  const q = query.value.trim()
  if (!q) return

  lastQuery.value = q
  searching.value = true
  error.value = false
  searchErrorMessage.value = null
  hasSearched.value = true
  importStatus.value = null
  visibleCount.value = RESULTS_PAGE_SIZE

  try {
    const response = await $fetch<SourceSearchResponse>('/api/sources/search', {
      params: { q },
      timeout: 30000
    })
    results.value = response.batches
    groups.value = response.groups
  } catch (err) {
    error.value = true
    results.value = []
    groups.value = []
    searchErrorMessage.value = getFetchErrorMessage(err)
  } finally {
    searching.value = false
  }
}

function getFetchErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const fetchError = err as FetchError
    const data = fetchError.data
    if (data && typeof data === 'object') {
      if ('message' in data && typeof data.message === 'string' && data.message.length > 0) {
        return data.message
      }
      if ('statusMessage' in data && typeof data.statusMessage === 'string' && data.statusMessage.length > 0) {
        return data.statusMessage
      }
    }
    if (typeof fetchError.statusMessage === 'string' && fetchError.statusMessage.length > 0) {
      return fetchError.statusMessage
    }
  }

  if (err instanceof Error) {
    return err.message
  }

  return 'Unknown error'
}

let pollingCancelled = false
onUnmounted(() => {
  pollingCancelled = true
  loadMoreObserver?.disconnect()
})

async function pollImportStatus(jobId: string, title: string, libraryMangaId: string) {
  const maxAttempts = 120
  let resolvedMangaId = libraryMangaId
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000))
    if (pollingCancelled) return
    const status = await $fetch<{
      status: string
      mangaId?: string
      error?: string
    }>(`/api/import/status/${jobId}`)

    resolvedMangaId = status.mangaId ?? libraryMangaId
    const libraryLink = `/admin/library/${resolvedMangaId}`

    if (status.status === 'queued' || status.status === 'processing') {
      importStatus.value = {
        title,
        message: `Syncing chapters and pages… (${status.status})`,
        error: false,
        progress: true,
        libraryLink
      }
      continue
    }

    if (status.status === 'completed') {
      importStatus.value = {
        title,
        message: 'Metadata sync complete. Chapter downloads may still be running.',
        error: false,
        progress: false,
        libraryLink
      }
      toast.add({
        title: 'Added to library',
        description: `${title} is in your library. Chapters continue syncing in the background.`,
        color: 'success',
        icon: 'i-lucide-check-circle'
      })
      return
    }

    importStatus.value = {
      title: `${title} — Sync failed`,
      message: status.error ?? 'Background sync failed',
      error: true,
      progress: false,
      libraryLink
    }
    toast.add({
      title: 'Background sync failed',
      description: status.error ?? 'The manga is in your library, but chapter sync failed.',
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
    return
  }

  importStatus.value = {
    title: `${title} — Still syncing`,
    message: 'Chapter downloads are still running. Open the manga to check progress.',
    error: false,
    progress: false,
    libraryLink: `/admin/library/${resolvedMangaId}`
  }
}

async function triggerImport(
  manga: Pick<SourceSearchResult, 'id' | 'title' | 'coverUrl' | 'status'>,
  sourceId: string
) {
  importingKey.value = `${sourceId}:${manga.id}`
  importStatus.value = { title: manga.title, message: 'Adding to library...', error: false, progress: true }

  try {
    const response = await $fetch<SourceImportResponse>('/api/sources/import', {
      method: 'POST',
      body: {
        sourceId,
        sourceMangaId: manga.id,
        title: manga.title,
        coverUrl: manga.coverUrl,
        status: manga.status,
        ...(importLanguages.value.length > 0 ? { languages: importLanguages.value } : {})
      }
    })

    importStatus.value = {
      title: manga.title,
      message: 'Added to library. Syncing chapters and pages…',
      error: false,
      progress: true,
      libraryLink: `/admin/library/${response.mangaId}`
    }

    await pollImportStatus(response.jobId, manga.title, response.mangaId)
  } catch (err) {
    const message = getFetchErrorMessage(err)
    importStatus.value = {
      title: `${manga.title} — Import failed`,
      message,
      error: true,
      progress: false
    }
    toast.add({
      title: 'Import failed',
      description: message,
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    importingKey.value = null
  }
}
</script>
