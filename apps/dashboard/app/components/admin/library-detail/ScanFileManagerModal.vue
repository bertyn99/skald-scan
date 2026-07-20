<template>
  <UModal
    v-model:open="open"
    title="Scan File Manager"
    :ui="{ content: 'sm:max-w-5xl' }"
  >
    <template #body>
      <div class="flex gap-4 h-[72vh]">
        <!-- Chapter sidebar -->
        <div class="w-52 shrink-0 overflow-y-auto border-r border-default pr-2">
          <p class="text-xs font-semibold uppercase tracking-wide text-muted mb-2 px-1">
            Chapters ({{ props.chapters.length }})
          </p>
          <div class="space-y-0.5">
            <button
              v-for="ch in props.chapters"
              :key="ch.id"
              type="button"
              class="flex items-center gap-2 w-full px-2 py-1.5 rounded text-left text-sm transition-colors"
              :class="selectedChapterId === ch.id
                ? 'bg-primary/10 text-highlighted font-medium'
                : 'hover:bg-elevated/50 text-toned'"
              @click="selectChapter(ch.id)"
            >
              <UIcon
                :name="chapterIcon(ch)"
                :class="chapterIconClass(ch)"
                class="shrink-0 size-4"
              />
              <span class="truncate flex-1">
                Ch.{{ ch.chapterNumber }}
              </span>
              <span class="text-xs text-muted tabular-nums shrink-0">
                {{ ch.pagesCount }}p
              </span>
            </button>
          </div>
        </div>

        <!-- Main content -->
        <div class="flex-1 overflow-y-auto min-w-0">
          <!-- Grid view -->
          <template v-if="viewMode === 'grid'">
            <!-- Loading -->
            <div
              v-if="loading"
              class="grid grid-cols-3 sm:grid-cols-4 gap-3"
            >
              <USkeleton
                v-for="i in 8"
                :key="i"
                class="aspect-[2/3] rounded-lg"
              />
            </div>

            <!-- Error -->
            <UAlert
              v-else-if="error"
              color="error"
              variant="subtle"
              icon="i-lucide-alert-circle"
              title="Failed to load pages"
              :description="error"
            />

            <!-- Chapter data -->
            <template v-else-if="pageData">
              <!-- Header + verification banner -->
              <div class="flex items-center gap-3 flex-wrap mb-4">
                <h3 class="text-base font-semibold text-highlighted">
                  Ch.{{ pageData.chapter.chapterNumber }}
                  <span
                    v-if="pageData.chapter.title"
                    class="text-muted font-normal"
                  >— {{ pageData.chapter.title }}</span>
                </h3>
                <UBadge
                  :color="verificationColor"
                  variant="subtle"
                  size="sm"
                >
                  {{ verificationLabel }}
                </UBadge>
                <span class="text-xs text-muted tabular-nums ml-auto">
                  {{ pageData.stats.actualCount }}/{{ pageData.stats.expectedCount }} pages · {{ formatSize(pageData.stats.totalSize) }}
                </span>
              </div>

              <!-- Missing pages warning -->
              <UAlert
                v-if="pageData.stats.missingCount > 0"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                class="mb-4"
                :title="`${pageData.stats.missingCount} page${pageData.stats.missingCount === 1 ? '' : 's'} missing`"
                :description="`Expected ${pageData.stats.expectedCount} pages, found ${pageData.stats.actualCount} in storage.`"
              />

              <!-- Page grid -->
              <div
                v-if="pageData.pages.length > 0"
                class="grid grid-cols-3 sm:grid-cols-4 gap-3"
              >
                <button
                  v-for="page in pageData.pages"
                  :key="page.pageNumber"
                  type="button"
                  class="group relative rounded-lg overflow-hidden border border-default bg-elevated/30 cursor-pointer transition-all hover:border-primary hover:ring-2 hover:ring-primary/20"
                  @click="openDetail(page.pageNumber)"
                >
                  <div class="aspect-[2/3] flex items-center justify-center bg-muted/20">
                    <img
                      :src="thumbnailUrl(page.pageNumber)"
                      :alt="`Page ${page.pageNumber}`"
                      loading="lazy"
                      class="max-h-full max-w-full object-contain transition-transform group-hover:scale-[1.02]"
                      @error="onImgError($event, page.pageNumber)"
                    >
                  </div>
                  <!-- Metadata overlay -->
                  <div class="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-1.5 py-1 text-white text-xs">
                    <div class="flex items-center justify-between">
                      <span class="font-semibold tabular-nums">#{{ page.pageNumber }}</span>
                      <span class="tabular-nums opacity-80">{{ formatSize(page.fileSize) }}</span>
                    </div>
                    <div
                      v-if="page.width && page.height"
                      class="text-[10px] opacity-60 tabular-nums"
                    >
                      {{ page.width }}×{{ page.height }}
                    </div>
                  </div>
                  <!-- Broken indicator -->
                  <div
                    v-if="brokenPages.has(page.pageNumber)"
                    class="absolute inset-0 flex items-center justify-center bg-error/10"
                  >
                    <UIcon
                      name="i-lucide-image-off"
                      class="size-6 text-error/60"
                    />
                  </div>
                </button>
              </div>

              <!-- Empty: no pages -->
              <div
                v-else
                class="py-12 text-center text-muted"
              >
                <UIcon
                  name="i-lucide-package-open"
                  class="size-8 mx-auto mb-2 opacity-50"
                />
                <p>No page files found for this chapter.</p>
                <p class="text-xs mt-1">
                  The chapter may not have been downloaded yet.
                </p>
              </div>
            </template>

            <!-- No chapter selected -->
            <div
              v-else
              class="py-12 text-center text-muted"
            >
              <UIcon
                name="i-lucide-mouse-pointer-click"
                class="size-8 mx-auto mb-2 opacity-50"
              />
              <p>Select a chapter from the sidebar to browse its pages.</p>
            </div>
          </template>

          <!-- Detail view -->
          <template v-else>
            <div class="h-full flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <UButton
                  icon="i-lucide-layout-grid"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  label="Back to grid"
                  @click="viewMode = 'grid'"
                />
                <span class="text-sm text-muted tabular-nums">
                  Page {{ detailPageNumber }} of {{ pageData?.pages.length ?? 0 }}
                </span>
              </div>
              <div class="flex-1 flex items-center justify-center min-h-0 relative bg-muted/20 rounded-lg overflow-hidden">
                <UButton
                  icon="i-lucide-chevron-left"
                  color="neutral"
                  variant="ghost"
                  size="lg"
                  class="absolute left-1 z-10"
                  :disabled="detailPageNumber <= 1"
                  @click="navigateDetail(-1)"
                />
                <img
                  :src="fullSizeUrl(detailPageNumber)"
                  :alt="`Page ${detailPageNumber}`"
                  class="max-h-full max-w-full object-contain"
                  @error="onFullImgError"
                >
                <UButton
                  icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="ghost"
                  size="lg"
                  class="absolute right-1 z-10"
                  :disabled="!pageData || detailPageNumber >= pageData.pages.length"
                  @click="navigateDetail(1)"
                />
              </div>
              <div
                v-if="detailPageMeta"
                class="flex items-center justify-center gap-4 text-xs text-muted tabular-nums"
              >
                <span>{{ formatSize(detailPageMeta.fileSize) }}</span>
                <span v-if="detailPageMeta.width && detailPageMeta.height">
                  {{ detailPageMeta.width }}×{{ detailPageMeta.height }}
                </span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import type { ChapterSummary } from '@skald-scan/shared'
import { ChapterStatus } from '@skald-scan/shared'

const open = defineModel<boolean>('open', { required: true })

const props = defineProps<{
  mangaId: string
  chapters: ChapterSummary[]
}>()

type PageRecord = {
  pageNumber: number
  r2Key: string | null
  imageUrl: string
  fileSize: number | null
  width: number | null
  height: number | null
  createdAt: Date | null
}

type PageListResponse = {
  chapter: {
    id: string
    title: string | null
    chapterNumber: number
    language: string | null
    pagesCount: number | null
    status: string | null
  }
  pages: PageRecord[]
  stats: {
    expectedCount: number
    actualCount: number
    missingCount: number
    totalSize: number
  }
}

const selectedChapterId = ref<string | undefined>(undefined)
const viewMode = ref<'grid' | 'detail'>('grid')
const detailPageNumber = ref(1)
const loading = ref(false)
const error = ref<string | null>(null)
const pageData = ref<PageListResponse | null>(null)
const brokenPages = ref<Set<number>>(new Set())

watch(open, (isOpen) => {
  if (isOpen) {
    viewMode.value = 'grid'
    brokenPages.value = new Set()
    if (!selectedChapterId.value && props.chapters.length > 0) {
      const firstAvailable = props.chapters.find(
        c => c.status === ChapterStatus.Available && c.pagesCount > 0
      )
      selectedChapterId.value = (firstAvailable ?? props.chapters[0])?.id
    }
  }
})

watch(selectedChapterId, () => {
  viewMode.value = 'grid'
  brokenPages.value = new Set()
  loadPages()
})

async function loadPages() {
  if (!selectedChapterId.value) {
    pageData.value = null
    return
  }
  loading.value = true
  error.value = null
  try {
    pageData.value = await $fetch<PageListResponse>(
      `/api/manga/${props.mangaId}/chapters/${selectedChapterId.value}/pages`
    )
  } catch (e) {
    error.value = (e as Error).message
    pageData.value = null
  } finally {
    loading.value = false
  }
}

function selectChapter(chapterId: string) {
  if (selectedChapterId.value !== chapterId) {
    selectedChapterId.value = chapterId
  }
}

function openDetail(pageNumber: number) {
  detailPageNumber.value = pageNumber
  viewMode.value = 'detail'
}

function navigateDetail(delta: number) {
  if (!pageData.value) return
  const next = detailPageNumber.value + delta
  if (next >= 1 && next <= pageData.value.pages.length) {
    detailPageNumber.value = next
  }
}

function thumbnailUrl(pageNumber: number): string {
  return `/api/manga/${props.mangaId}/chapters/${selectedChapterId.value}/pages/${pageNumber}?w=300`
}

function fullSizeUrl(pageNumber: number): string {
  return `/api/manga/${props.mangaId}/chapters/${selectedChapterId.value}/pages/${pageNumber}?w=1200`
}

function onImgError(_e: Event, pageNumber: number) {
  brokenPages.value = new Set([...brokenPages.value, pageNumber])
}

function onFullImgError(e: Event) {
  const img = e.target as HTMLImageElement
  img.style.display = 'none'
}

const detailPageMeta = computed(() =>
  pageData.value?.pages.find(p => p.pageNumber === detailPageNumber.value) ?? null
)

const verificationColor = computed(() => {
  if (!pageData.value) return 'neutral'
  const { expectedCount, actualCount } = pageData.value.stats
  if (expectedCount === 0) return 'neutral'
  if (actualCount === expectedCount) return 'success'
  if (actualCount === 0) return 'error'
  return 'warning'
})

const verificationLabel = computed(() => {
  if (!pageData.value) return ''
  const { expectedCount, actualCount } = pageData.value.stats
  if (expectedCount === 0) return 'No pages expected'
  if (actualCount === expectedCount) return 'Complete'
  if (actualCount === 0) return 'Not downloaded'
  return `${actualCount}/${expectedCount}`
})

function chapterIcon(ch: ChapterSummary): string {
  if (ch.status === ChapterStatus.Available && ch.pagesCount > 0) {
    return 'i-lucide-check-circle-2'
  }
  if (ch.status === ChapterStatus.Available) {
    return 'i-lucide-circle-dashed'
  }
  return 'i-lucide-loader-circle'
}

function chapterIconClass(ch: ChapterSummary): string {
  if (ch.status === ChapterStatus.Available && ch.pagesCount > 0) {
    return 'text-success'
  }
  if (ch.status === ChapterStatus.Available) {
    return 'text-muted'
  }
  return 'text-warning'
}

function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>
