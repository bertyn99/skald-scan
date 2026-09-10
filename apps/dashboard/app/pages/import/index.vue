<template>
  <UPage>
    <UPageHeader
      title="Import Manga"
      description="Search across 13 manga sources and import titles into your library."
      :links="[{ label: 'View library', icon: 'i-lucide-library', to: '/library', color: 'neutral', variant: 'outline' }]"
    />

    <UPageBody class="space-y-6">
      <AdminImportPageSearchForm
        v-model:query="query"
        :searching="searching"
        @search="doSearch"
      />

      <AdminImportPageImportStatusAlert
        v-if="importStatus"
        :status="importStatus"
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

        <AdminImportPageGroupedResults
          v-if="viewMode === 'grouped'"
          :groups="displayedGroups"
          :importing-key="importingKey"
          @import="triggerImport"
        />

        <AdminImportPageSourceResults
          v-else
          :batches="displayedBatches"
          :importing-key="importingKey"
          @import="triggerImport"
        />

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
import type {
  ImportStatus,
  SourceImportResponse,
  SourceSearchResponse,
  SourceSearchResult
} from '~/components/admin/import-page/types'

definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

useHead({ title: 'Import — Skald Scan Dashboard' })

const toast = useToast()
const mangaOps = useMangaOps()
const route = useRoute()

const query = ref('')
const lastQuery = ref('')
const hasSearched = ref(false)
const searching = ref(false)
const error = ref(false)
const searchErrorMessage = ref<string | null>(null)
const viewMode = ref<'grouped' | 'source'>('grouped')
const results = ref<SourceSearchResponse['batches']>([])
const groups = ref<SourceSearchResponse['groups']>([])
const importingKey = ref<string | null>(null)
const importStatus = ref<ImportStatus | null>(null)

const {
  loadMoreSentinel,
  totalResults,
  hasAnyError,
  displayedGroups,
  displayedBatches,
  hasMoreResults,
  resetPagination
} = useImportPagination(groups, results, viewMode)

async function doSearch() {
  const q = query.value.trim()
  if (!q) return

  lastQuery.value = q
  searching.value = true
  error.value = false
  searchErrorMessage.value = null
  hasSearched.value = true
  importStatus.value = null
  resetPagination()

  try {
    const response = await mangaOps.searchSources<SourceSearchResponse>(q)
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
})

async function pollImportStatus(jobId: string, title: string, libraryMangaId: string) {
  let resolvedMangaId = libraryMangaId

  const { snapshot, timedOut } = await mangaOps.waitForImport(jobId, {
    shouldContinue: () => !pollingCancelled,
    onSnapshot: (status) => {
      resolvedMangaId = status.mangaId ?? resolvedMangaId
      const libraryLink = `/library/${resolvedMangaId}`
      if (status.status === 'queued' || status.status === 'processing') {
        importStatus.value = {
          title,
          message: `Syncing chapters and pages… (${status.status})`,
          error: false,
          progress: true,
          libraryLink
        }
      }
    }
  })

  if (pollingCancelled) return

  const libraryLink = `/library/${resolvedMangaId}`

  if (timedOut) {
    importStatus.value = {
      title: `${title} — Still syncing`,
      message: 'Chapter downloads are still running. Open the manga to check progress.',
      error: false,
      progress: false,
      libraryLink
    }
    return
  }

  if (!snapshot) return

  switch (snapshot.status) {
    case 'completed':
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
    case 'failed':
      importStatus.value = {
        title: `${title} — Sync failed`,
        message: snapshot.error ?? 'Background sync failed',
        error: true,
        progress: false,
        libraryLink
      }
      toast.add({
        title: 'Background sync failed',
        description: snapshot.error ?? 'The manga is in your library, but chapter sync failed.',
        color: 'error',
        icon: 'i-lucide-alert-circle'
      })
      return
    case 'queued':
    case 'processing':
      return
    default: {
      const _exhaustive: never = snapshot.status
      throw new Error(`Unhandled import status: ${String(_exhaustive)}`)
    }
  }
}

async function triggerImport(
  manga: Pick<SourceSearchResult, 'id' | 'title' | 'coverUrl' | 'status'>,
  sourceId: string
) {
  importingKey.value = `${sourceId}:${manga.id}`
  importStatus.value = { title: manga.title, message: 'Adding to library...', error: false, progress: true }

  try {
    const response = await mangaOps.importFromSource<SourceImportResponse>({
      sourceId,
      sourceMangaId: manga.id,
      title: manga.title,
      coverUrl: manga.coverUrl,
      status: manga.status
    })

    importStatus.value = {
      title: manga.title,
      message: 'Added to library. Syncing chapters and pages…',
      error: false,
      progress: true,
      libraryLink: `/library/${response.mangaId}`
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

onMounted(() => {
  const q = typeof route.query.q === 'string' ? route.query.q.trim() : ''
  if (q) {
    query.value = q
    doSearch()
  }
})
</script>
