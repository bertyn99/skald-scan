<template>
  <UPage>
    <UBreadcrumb
      :items="breadcrumbItems"
      class="mb-2"
    />

    <div
      v-if="pending"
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

        <AdminLibraryDetailLanguageManagement
          :manga-id="mangaId"
          :languages="syncInfo?.languages ?? null"
          :has-manga-dex-id="!!mangaData.mangaDexId"
          @saved="refresh"
          @resync="triggerSync"
        />

        <AdminLibraryDetailSourceManagement
          :manga-id="mangaId"
          :sources="sourceList"
          :pending="sourcesPending"
          @changed="refreshSources"
        />

        <AdminLibraryDetailChapterRangeSync
          v-if="sourceList.length"
          :manga-id="mangaId"
          :source-options="rangeSourceOptions"
          @synced="refresh"
        />

        <section class="space-y-4">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 class="text-base font-semibold text-highlighted">
                Chapters
              </h2>
              <p class="text-sm text-muted mt-0.5">
                {{ chapters.length }} chapter{{ chapters.length === 1 ? '' : 's' }} in this title
              </p>
            </div>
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
          <AdminChapterList
            :chapters="chapters"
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

definePageMeta({ layout: 'admin', middleware: 'admin' })

const route = useRoute()
const router = useRouter()
const toast = useToast()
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

const breadcrumbItems = computed(() => [
  { label: 'Library', to: '/admin/library', icon: 'i-lucide-library' },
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

async function triggerSync() {
  syncing.value = true
  try {
    await $fetch(`/api/manga/${mangaId}/sync`, { method: 'POST' })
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
    const tagsJson = data.tags.trim()
      ? JSON.stringify(data.tags.split(',').map(t => t.trim()).filter(Boolean))
      : null
    await $fetch(`/api/manga/${mangaId}`, {
      method: 'PUT',
      body: {
        title: data.title.trim(),
        author: data.author.trim() || null,
        artist: data.artist.trim() || null,
        description: data.description.trim() || null,
        tags: tagsJson,
        status: data.status
      }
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
    await $fetch(`/api/manga/${mangaId}`, { method: 'DELETE' })
    toast.add({ title: 'Manga deleted', color: 'success' })
    await router.push('/admin/library')
  } catch (err) {
    toast.add({ title: 'Delete failed', description: (err as Error).message, color: 'error' })
  } finally {
    deleting.value = false
    showDeleteModal.value = false
  }
}
</script>
