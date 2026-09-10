<template>
  <UPage>
    <UBreadcrumb
      :items="breadcrumbItems"
      class="mb-2"
    />

    <div
      v-if="pending && !mangaData"
      class="space-y-6"
    >
      <div class="flex gap-6">
        <USkeleton class="w-40 h-56 rounded-lg shrink-0" />
        <div class="flex-1 space-y-3">
          <USkeleton class="h-8 w-2/3" />
          <USkeleton class="h-4 w-1/3" />
          <USkeleton class="h-20 w-full" />
        </div>
      </div>
      <USkeleton class="h-48 w-full rounded-lg" />
    </div>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-alert-circle"
      title="Could not load manga"
      description="This title could not be fetched."
      :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else-if="mangaData">
      <UPageHeader :title="mangaData.title">
        <template #links>
          <UBadge
            :color="statusColor"
            variant="subtle"
            size="lg"
          >
            {{ mangaData.status }}
          </UBadge>
          <UButton
            icon="i-lucide-upload"
            variant="outline"
            color="neutral"
            label="Upload chapter"
            @click="showZipUpload = true"
          />
          <UButton
            v-if="mangaData.mangaDexId"
            icon="i-lucide-refresh-cw"
            variant="outline"
            color="neutral"
            label="Sync now"
            :loading="syncing"
            @click="triggerSync"
          />
          <UButton
            v-if="hasPreviewableChapters"
            icon="i-lucide-images"
            variant="outline"
            color="neutral"
            label="Browse pages"
            @click="openScanBrowser()"
          />
          <UButton
            v-if="!editing"
            icon="i-lucide-pencil"
            variant="outline"
            color="neutral"
            label="Edit metadata"
            @click="editing = true"
          />
          <UButton
            icon="i-lucide-trash-2"
            variant="outline"
            color="error"
            label="Delete"
            @click="showDeleteModal = true"
          />
        </template>
      </UPageHeader>

      <UPageBody class="space-y-8">
        <div class="flex flex-col md:flex-row gap-6">
          <AdminLibraryDetailCoverDisplay
            :cover-url="displayCoverUrl"
            :title="mangaData.title"
            @upload="handleCoverUpload"
          />
          <div class="flex-1 min-w-0">
            <AdminLibraryDetailMetadataDisplay
              v-if="!editing"
              :manga="mangaData"
              :sync-info="syncInfo"
            />
            <AdminLibraryDetailMetadataEditForm
              v-else
              :manga="mangaData"
              :saving="saving"
              @save="handleSaveMetadata"
              @cancel="editing = false"
            />
          </div>
        </div>

        <AdminChapterImportStats
          v-if="chapterStats"
          :stats="chapterStats"
          :sync="syncInfo"
        />

        <AdminLibraryDetailPopularityManagement :manga-id="mangaId" />

        <AdminLibraryDetailSourceManagement
          :manga-id="mangaId"
          :sources="sourceList"
          :pending="sourcesPending"
          @changed="onSourcesChanged"
        />

        <AdminLibraryDetailChapterRangeSync
          v-if="sourceList.length"
          :manga-id="mangaId"
          :manga-title="mangaData.title"
          :source-options="rangeSourceOptions"
          :language-options="rangeLanguageOptions"
          @synced="softRefresh"
        />

        <AdminLibraryDetailLanguageManagement
          :manga-id="mangaId"
          :languages="syncInfo?.languages ?? null"
          :available-languages="availableImportLanguages"
          @saved="onLanguagesSaved"
        />

        <section class="space-y-4">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 class="text-base font-semibold text-highlighted">
                Chapters
              </h2>
              <p class="text-sm text-muted mt-0.5">
                {{ visibleChapterCountLabel }}
              </p>
            </div>
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center shrink-0">
              <USelectMenu
                v-model="chapterLangFilter"
                :items="chapterLangFilterItems"
                value-key="value"
                label-key="label"
                icon="i-lucide-languages"
                :search-input="false"
                aria-label="Filter chapters by language"
                class="w-full sm:w-56"
              />
              <UButton
                icon="i-lucide-layers-2"
                variant="outline"
                color="neutral"
                label="Clean duplicates"
                :loading="pruningDuplicates"
                :disabled="pruningDuplicates || chapters.length === 0"
                @click="pruneDuplicateChapters"
              />
              <UButton
                v-if="hasPreviewableChapters"
                icon="i-lucide-images"
                variant="outline"
                color="primary"
                label="Browse page files"
                class="shrink-0"
                @click="openScanBrowser()"
              />
            </div>
          </div>

          <UCard
            v-if="selectedChapterCount > 0 && rangeSourceOptions.length"
            variant="subtle"
          >
            <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div class="space-y-1 min-w-0">
                <p class="text-sm font-medium text-highlighted">
                  {{ selectedChapterCount }} chapter{{ selectedChapterCount === 1 ? '' : 's' }} selected
                </p>
                <p class="text-xs text-muted">
                  Re-download only the checked rows from a linked source (max 50).
                </p>
              </div>
              <div class="flex flex-col sm:flex-row gap-2 sm:items-end shrink-0">
                <UFormField
                  label="Source"
                  class="sm:w-56"
                >
                  <USelectMenu
                    v-model="selectedSyncSourceId"
                    :items="rangeSourceOptions"
                    value-key="value"
                    label-key="label"
                    placeholder="Select a source"
                    class="w-full"
                  />
                </UFormField>
                <div class="flex gap-2">
                  <UButton
                    icon="i-lucide-refresh-cw"
                    color="primary"
                    :label="`Sync selected (${selectedChapterCount})`"
                    :loading="selectedSyncing"
                    :disabled="!selectedSyncSourceId || selectedChapterCount > 50"
                    @click="syncSelectedChapters"
                  />
                  <UButton
                    variant="ghost"
                    color="neutral"
                    label="Clear"
                    :disabled="selectedSyncing"
                    @click="clearChapterSelection"
                  />
                </div>
              </div>
            </div>
          </UCard>

          <AdminChapterList
            v-model:row-selection="chapterRowSelection"
            :chapters="visibleChapters"
            :empty-title="chapterListEmptyTitle"
            :empty-description="chapterListEmptyDescription"
            @preview="openScanBrowser"
          />
        </section>
      </UPageBody>
    </template>

    <AdminLibraryDetailZipUploadModal
      v-model:open="showZipUpload"
      :uploading="zipUploading"
      :status="zipStatus"
      @upload="handleZipUpload"
    />

    <AdminLibraryDetailDeleteMangaModal
      v-model:open="showDeleteModal"
      :loading="deleting"
      :title="mangaData?.title ?? ''"
      @confirm="confirmDelete"
    />

    <AdminLibraryDetailScanFileManagerModal
      v-model:open="showPreviewScan"
      :manga-id="mangaId"
      :chapters="chapters"
      :initial-chapter-id="scanInitialChapterId"
    />
  </UPage>
</template>

<script setup lang="ts">
import type {
  ChapterImportStats,
  ChapterSummary,
  MangaFull,
  MangaSyncInfo
} from '@skald-scan/shared'
import type { SourceRow } from '~/components/admin/library-detail/SourceManagement.vue'
import { languageLabel } from '~/utils/language-labels'

definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

const route = useRoute()
const router = useRouter()
const toast = useToast()
const mangaOps = useMangaOps()
const mangaId = route.params.id as string

useHead({ title: 'Manga Detail — Skald Scan Dashboard' })

type MangaDetailResponse = {
  manga: MangaFull
  chapters: ChapterSummary[]
  sync: MangaSyncInfo | null
  chapterStats: ChapterImportStats
}

// Admin views always operate on canonical EN metadata — the edit form saves
// to manga.title/description (canonical), so pre-filling with a localized
// title would clobber the English canonical on save.
const { data: response, pending, error, refresh } = await useFetch<MangaDetailResponse>(`/api/manga/${mangaId}`, {
  query: { lang: 'en' }
})

/** Re-fetch detail without swapping the page to skeletons (those only show when mangaData is empty). */
async function softRefresh() {
  await refresh()
}

const mangaData = computed(() => response.value?.manga)
const chapters = computed(() => response.value?.chapters ?? [])
const hasPreviewableChapters = computed(() =>
  chapters.value.some(c => c.status === 'available' && c.pagesCount > 0)
)
const syncInfo = computed(() => response.value?.sync ?? null)
const chapterStats = computed(() => response.value?.chapterStats ?? null)
const displayCoverUrl = computed(() =>
  mangaData.value ? mangaCoverUrl(mangaData.value.id, mangaData.value.coverUrl) : null
)

const chapterLangFilter = ref('all')

const chapterLangCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const chapter of chapters.value) {
    const lang = (chapter.language ?? 'en').toLowerCase()
    counts.set(lang, (counts.get(lang) ?? 0) + 1)
  }
  return counts
})

const chapterLangCodes = computed(() => {
  const langs = new Set<string>(chapterLangCounts.value.keys())
  for (const lang of availableImportLanguages.value) langs.add(lang)
  if (langs.size === 0) langs.add('en')
  return [...langs].sort((a, b) => a.localeCompare(b))
})

const chapterLangFilterItems = computed(() => [
  { label: `All (${chapters.value.length})`, value: 'all' },
  ...chapterLangCodes.value.map((lang) => {
    const count = chapterLangCounts.value.get(lang) ?? 0
    return {
      label: `${languageLabel(lang)} (${count})`,
      value: lang
    }
  })
])

const visibleChapters = computed(() => {
  if (chapterLangFilter.value === 'all') return chapters.value
  return chapters.value.filter(
    chapter => (chapter.language ?? 'en').toLowerCase() === chapterLangFilter.value
  )
})

const visibleChapterCountLabel = computed(() => {
  const visible = visibleChapters.value.length
  const total = chapters.value.length
  const noun = total === 1 ? 'chapter' : 'chapters'
  if (chapterLangFilter.value === 'all' || visible === total) {
    return `${total} ${noun} in this title`
  }
  return `${visible} of ${total} ${noun} · ${languageLabel(chapterLangFilter.value)}`
})

const chapterListEmptyTitle = computed(() => {
  if (chapterLangFilter.value === 'all') return 'No chapters yet'
  return `No ${languageLabel(chapterLangFilter.value)} chapters`
})

const chapterListEmptyDescription = computed(() => {
  if (chapterLangFilter.value === 'all') {
    return 'Chapters will appear here after import or upload.'
  }
  return `Turn on ${languageLabel(chapterLangFilter.value)} under Import languages to sync this locale.`
})

const breadcrumbItems = computed(() => [
  { label: 'Library', to: '/library', icon: 'i-lucide-library' },
  { label: mangaData.value?.title ?? 'Loading...' }
])

const statusColor = computed(() => {
  switch (mangaData.value?.status) {
    case 'completed': return 'success'
    case 'ongoing': return 'primary'
    case 'hiatus': return 'warning'
    case 'cancelled': return 'error'
    default: return 'neutral'
  }
})

const editing = ref(false)
const saving = ref(false)
const syncing = ref(false)
const deleting = ref(false)
const showZipUpload = ref(false)
const showDeleteModal = ref(false)
const showPreviewScan = ref(false)
const scanInitialChapterId = ref<string | undefined>(undefined)

const chapterRowSelection = ref<Record<string, boolean>>({})
const selectedSyncSourceId = ref('')
const selectedSyncing = ref(false)
const pruningDuplicates = ref(false)

const selectedChapterIds = computed(() =>
  Object.entries(chapterRowSelection.value)
    .filter(([, selected]) => selected)
    .map(([id]) => id)
)

const selectedChapterCount = computed(() => selectedChapterIds.value.length)

function clearChapterSelection() {
  chapterRowSelection.value = {}
}

async function onSourcesChanged() {
  await Promise.all([refreshSources(), softRefresh()])
}

async function pruneDuplicateChapters() {
  pruningDuplicates.value = true
  try {
    const result = await mangaOps.pruneDuplicates(mangaId)
    toast.add({
      title: result.pruned > 0
        ? `Removed ${result.pruned} duplicate chapter${result.pruned === 1 ? '' : 's'}`
        : 'No duplicate chapters found',
      description: result.titlesNormalized
        ? `Normalized ${result.titlesNormalized} chapter title${result.titlesNormalized === 1 ? '' : 's'}`
        : undefined,
      color: 'success'
    })
    clearChapterSelection()
    await softRefresh()
  } catch (err) {
    toast.add({
      title: 'Failed to clean duplicates',
      description: err instanceof Error ? err.message : 'Cleanup failed',
      color: 'error'
    })
  } finally {
    pruningDuplicates.value = false
  }
}

async function syncSelectedChapters() {
  if (!selectedSyncSourceId.value || selectedChapterIds.value.length === 0) return
  if (selectedChapterIds.value.length > 50) {
    toast.add({
      title: 'Too many chapters',
      description: 'Select at most 50 chapters per sync.',
      color: 'error'
    })
    return
  }

  selectedSyncing.value = true
  try {
    const result = await mangaOps.syncRange(mangaId, {
      sourceId: selectedSyncSourceId.value,
      chapterIds: selectedChapterIds.value
    })
    toast.add({
      title: 'Selected chapters queued',
      description: `${result.queued} marked Pending; ${result.admitted} admitted to the Download wave.`,
      color: 'success',
      icon: 'i-lucide-check-circle'
    })
    clearChapterSelection()
    setTimeout(() => softRefresh(), 2000)
  } catch (err) {
    toast.add({
      title: 'Sync selected failed',
      description: err instanceof Error ? err.message : 'Sync failed',
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    selectedSyncing.value = false
  }
}

function openScanBrowser(chapterId?: string) {
  scanInitialChapterId.value = chapterId
  showPreviewScan.value = true
}

const mangaIdRef = computed(() => mangaId)
const { uploading: zipUploading, status: zipStatus, uploadChapterZip } = useChapterZipUpload(mangaIdRef)

const { data: sourcesData, pending: sourcesPending, refresh: refreshSources } = await useFetch<{ sources: SourceRow[] }>(`/api/manga/${mangaId}/sources`)
const sourceList = computed(() => sourcesData.value?.sources ?? [])

const rangeSourceOptions = computed(() => {
  if (!sourcesData.value?.sources) return []
  return sourcesData.value.sources.map(s => ({
    label: s.syncPriority !== null ? `${s.sourceName} · #${s.syncPriority + 1}` : s.sourceName,
    value: s.sourceId
  }))
})

const availableImportLanguages = computed(() => {
  const langs = new Set<string>()
  for (const source of sourceList.value) {
    if (source.kind === 'metadata') continue
    for (const lang of source.defaultLanguages) langs.add(lang)
    for (const lang of source.languages ?? []) langs.add(lang)
  }
  for (const lang of syncInfo.value?.languages ?? []) langs.add(lang)
  return [...langs].sort((a, b) => a.localeCompare(b))
})

const rangeLanguageOptions = computed(() =>
  availableImportLanguages.value.map(lang => ({
    label: `${languageLabel(lang)} (${lang.toUpperCase()})`,
    value: lang
  }))
)

watch(chapterLangFilter, () => {
  chapterRowSelection.value = {}
})

async function onLanguagesSaved() {
  await Promise.all([refresh(), refreshSources()])
}

watch(rangeSourceOptions, (opts) => {
  if (!selectedSyncSourceId.value && opts[0]) {
    selectedSyncSourceId.value = opts[0].value
  }
}, { immediate: true })

async function triggerSync() {
  syncing.value = true
  try {
    await mangaOps.sync(mangaId)
    toast.add({ title: 'Sync queued', color: 'success' })
    await refresh()
  } catch (err) {
    toast.add({ title: 'Sync failed', description: (err as Error).message, color: 'error' })
  } finally {
    syncing.value = false
  }
}

async function handleSaveMetadata(data: {
  title: string
  author: string
  artist: string
  description: string
  tags: string
  status: string
}) {
  if (!data.title.trim()) return
  saving.value = true
  try {
    await mangaOps.updateMetadata(mangaId, {
      title: data.title,
      author: data.author,
      artist: data.artist,
      description: data.description,
      tags: data.tags,
      status: data.status
    })
    editing.value = false
    await refresh()
    toast.add({ title: 'Metadata saved', color: 'success' })
  } catch (err) {
    toast.add({ title: 'Save failed', description: (err as Error).message, color: 'error' })
  } finally {
    saving.value = false
  }
}

async function handleCoverUpload(file: File) {
  try {
    await uploadMangaCover(mangaId, file)
    await refresh()
    toast.add({ title: 'Cover uploaded', color: 'success' })
  } catch (err) {
    toast.add({ title: 'Cover upload failed', description: (err as Error).message, color: 'error' })
  }
}

async function handleZipUpload(file: File, chapterNumber: number) {
  const chapterId = await uploadChapterZip(file, chapterNumber)
  if (chapterId) {
    await refresh()
    showZipUpload.value = false
  }
}

async function confirmDelete() {
  deleting.value = true
  try {
    await mangaOps.deleteManga(mangaId)
    clearNuxtData(key => typeof key === 'string' && key.includes('/api/manga'))
    toast.add({ title: 'Manga deleted', color: 'success' })
    await router.push('/library')
  } catch (err) {
    toast.add({ title: 'Delete failed', description: (err as Error).message, color: 'error' })
  } finally {
    deleting.value = false
    showDeleteModal.value = false
  }
}
</script>
