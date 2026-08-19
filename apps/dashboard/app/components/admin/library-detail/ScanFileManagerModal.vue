<template>
  <UModal
    v-model:open="open"
    title="Scan File Manager"
    :ui="{ content: 'sm:max-w-6xl' }"
  >
    <template #body>
      <div class="flex gap-4 h-[min(80vh,820px)] min-h-[480px]">
        <div class="w-48 shrink-0 overflow-y-auto border-r border-default pr-2">
          <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-toned mb-2 px-1">
            Chapters ({{ props.chapters.length }})
          </p>
          <div class="space-y-0.5">
            <button
              v-for="ch in props.chapters"
              :key="ch.id"
              type="button"
              class="flex items-center gap-2 w-full px-2 py-1.5 rounded-sm text-left text-sm transition-colors"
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

        <div class="flex-1 flex flex-col min-w-0 min-h-0">
          <template v-if="viewMode === 'grid'">
            <div
              v-if="loading"
              class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 overflow-y-auto pr-1"
            >
              <USkeleton
                v-for="i in 8"
                :key="i"
                class="aspect-[2/3] rounded-sm"
              />
            </div>

            <UAlert
              v-else-if="error"
              color="error"
              variant="subtle"
              icon="i-lucide-alert-circle"
              title="Failed to load pages"
              :description="error"
            />

            <template v-else-if="pageData">
              <div class="flex items-center gap-3 flex-wrap mb-3 shrink-0">
                <h3 class="font-display text-base font-semibold text-highlighted">
                  Ch.{{ pageData.chapter.chapterNumber }}
                  <span
                    v-if="pageData.chapter.title"
                    class="text-muted font-normal"
                  >: {{ pageData.chapter.title }}</span>
                </h3>
                <UBadge
                  :color="verificationColor"
                  variant="subtle"
                  size="sm"
                >
                  {{ verificationLabel }}
                </UBadge>
                <span class="text-xs text-muted tabular-nums ml-auto">
                  {{ pageData.stats.actualCount }}/{{ pageData.stats.expectedCount }} pages
                  <span class="text-toned">·</span>
                  {{ formatSize(pageData.stats.totalSize) }}
                </span>
              </div>

              <UAlert
                v-if="pageData.stats.missingCount > 0"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                class="mb-3 shrink-0"
                :title="`${pageData.stats.missingCount} page${pageData.stats.missingCount === 1 ? '' : 's'} missing`"
                :description="`Expected ${pageData.stats.expectedCount} pages, found ${pageData.stats.actualCount} in storage.`"
              />

              <div
                v-if="pageData.pages.length > 0"
                class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 overflow-y-auto pr-1 flex-1 min-h-0"
              >
                <button
                  v-for="page in pageData.pages"
                  :key="page.pageNumber"
                  type="button"
                  class="group relative rounded-sm overflow-hidden border border-default bg-muted/30 cursor-pointer transition-all hover:border-primary hover:ring-2 hover:ring-primary/25 text-left"
                  @click="openDetail(page.pageNumber)"
                >
                  <div class="relative aspect-[2/3] w-full overflow-hidden bg-elevated/50">
                    <img
                      :src="thumbnailUrl(page.pageNumber)"
                      :alt="`Page ${page.pageNumber}`"
                      loading="lazy"
                      class="absolute inset-0 size-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.03]"
                      @error="onImgError($event, page.pageNumber)"
                    >
                    <div
                      v-if="brokenPages.has(page.pageNumber)"
                      class="absolute inset-0 flex items-center justify-center bg-error/10"
                    >
                      <UIcon
                        name="i-lucide-image-off"
                        class="size-6 text-error/60"
                      />
                    </div>
                  </div>
                  <div class="px-2 py-1.5 bg-elevated/80 border-t border-default">
                    <div class="flex items-center justify-between text-xs">
                      <span class="font-mono font-semibold tabular-nums text-highlighted">#{{ page.pageNumber }}</span>
                      <span class="text-toned tabular-nums">{{ formatSize(page.fileSize) }}</span>
                    </div>
                    <p
                      v-if="page.width && page.height"
                      class="font-mono text-[10px] text-toned tabular-nums mt-0.5"
                    >
                      {{ page.width }}×{{ page.height }}
                    </p>
                  </div>
                </button>
              </div>

              <div
                v-else
                class="py-12 text-center text-muted flex-1"
              >
                <UIcon
                  name="i-lucide-package-open"
                  class="size-8 mx-auto mb-2 opacity-50"
                />
                <p>No page files found for this chapter.</p>
              </div>
            </template>

            <div
              v-else
              class="py-12 text-center text-muted flex-1"
            >
              <UIcon
                name="i-lucide-mouse-pointer-click"
                class="size-8 mx-auto mb-2 opacity-50"
              />
              <p>Select a chapter from the sidebar to browse its pages.</p>
            </div>
          </template>

          <template v-else>
            <div class="flex flex-col gap-3 min-h-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <UButton
                  icon="i-lucide-layout-grid"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  label="Back to grid"
                  @click="viewMode = 'grid'"
                />
                <span class="font-mono text-xs text-muted tabular-nums">
                  Page {{ detailPageNumber }} / {{ pageData?.pages.length ?? 0 }}
                </span>
                <div class="ml-auto flex items-center gap-1">
                  <UButton
                    icon="i-lucide-minus"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    square
                    aria-label="Zoom out"
                    :disabled="detailZoom <= ZOOM_MIN"
                    @click="adjustZoom(-ZOOM_STEP)"
                  />
                  <span class="font-mono text-[10px] uppercase tracking-wider text-toned w-12 text-center tabular-nums">
                    {{ detailZoom }}%
                  </span>
                  <UButton
                    icon="i-lucide-plus"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    square
                    aria-label="Zoom in"
                    :disabled="detailZoom >= ZOOM_MAX"
                    @click="adjustZoom(ZOOM_STEP)"
                  />
                  <UButton
                    label="Fit width"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    @click="detailZoom = ZOOM_FIT_WIDTH"
                  />
                  <UButton
                    label="Fit page"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    @click="fitPageInView"
                  />
                </div>
              </div>

              <div
                ref="detailScrollRef"
                class="flex-1 min-h-0 overflow-auto rounded-sm bg-muted/25 ring-1 ring-default p-3"
              >
                <div
                  class="mx-auto"
                  :style="{ width: `${detailZoom}%` }"
                >
                  <img
                    :key="`${selectedChapterId}-${detailPageNumber}`"
                    :src="fullSizeUrl(detailPageNumber)"
                    :alt="`Page ${detailPageNumber}`"
                    class="block w-full h-auto shadow-md ring-1 ring-default/50 bg-default"
                    @error="onFullImgError"
                  >
                </div>
              </div>

              <div class="flex items-center justify-between gap-2 shrink-0">
                <UButton
                  icon="i-lucide-chevron-left"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  label="Previous"
                  :disabled="detailPageNumber <= 1"
                  @click="navigateDetail(-1)"
                />
                <div
                  v-if="detailPageMeta"
                  class="flex items-center justify-center gap-3 text-xs text-muted tabular-nums font-mono"
                >
                  <span>{{ formatSize(detailPageMeta.fileSize) }}</span>
                  <span
                    v-if="detailPageMeta.width && detailPageMeta.height"
                  >
                    {{ detailPageMeta.width }}×{{ detailPageMeta.height }}
                  </span>
                </div>
                <UButton
                  icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  label="Next"
                  trailing
                  :disabled="!pageData || detailPageNumber >= pageData.pages.length"
                  @click="navigateDetail(1)"
                />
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
import { ChapterStatus, pageUrl } from '@skald-scan/shared'
import { defaultWindow, useEventListener } from '@vueuse/core'

const open = defineModel<boolean>('open', { required: true })

const props = defineProps<{
  mangaId: string
  chapters: ChapterSummary[]
  initialChapterId?: string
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

const ZOOM_MIN = 10
const ZOOM_MAX = 200
const ZOOM_STEP = 10
const ZOOM_DEFAULT = 90
const ZOOM_FIT_WIDTH = 100

const selectedChapterId = ref<string | undefined>(undefined)
const viewMode = ref<'grid' | 'detail'>('grid')
const detailPageNumber = ref(1)
const detailZoom = ref(ZOOM_DEFAULT)
const detailScrollRef = ref<HTMLElement | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const pageData = ref<PageListResponse | null>(null)
const brokenPages = ref<Set<number>>(new Set())

watch(open, (isOpen) => {
  if (isOpen) {
    viewMode.value = 'grid'
    detailZoom.value = ZOOM_DEFAULT
    brokenPages.value = new Set()
    const fromProp = props.initialChapterId
      && props.chapters.some(c => c.id === props.initialChapterId)
      ? props.initialChapterId
      : undefined
    if (fromProp) {
      selectedChapterId.value = fromProp
    } else if (!selectedChapterId.value && props.chapters.length > 0) {
      const firstAvailable = props.chapters.find(
        c => c.status === ChapterStatus.Available && c.pagesCount > 0
      )
      selectedChapterId.value = (firstAvailable ?? props.chapters[0])?.id
    }
  }
})

watch(() => props.initialChapterId, (chapterId) => {
  if (!open.value || !chapterId) {
    return
  }
  if (props.chapters.some(c => c.id === chapterId)) {
    selectedChapterId.value = chapterId
  }
})

watch(selectedChapterId, () => {
  viewMode.value = 'grid'
  detailZoom.value = ZOOM_DEFAULT
  brokenPages.value = new Set()
  loadPages()
})

watch(detailPageNumber, () => {
  detailScrollRef.value?.scrollTo({ top: 0, left: 0 })
})

function onDetailKeydown(event: KeyboardEvent) {
  if (!open.value || viewMode.value !== 'detail') {
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    navigateDetail(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    navigateDetail(1)
  } else if (event.key === '+' || event.key === '=') {
    event.preventDefault()
    adjustZoom(ZOOM_STEP)
  } else if (event.key === '-') {
    event.preventDefault()
    adjustZoom(-ZOOM_STEP)
  }
}

const detailKeydownTarget = computed(() =>
  open.value && viewMode.value === 'detail' ? defaultWindow : null
)

useEventListener(detailKeydownTarget, 'keydown', onDetailKeydown, { passive: false })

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
  detailZoom.value = ZOOM_DEFAULT
  viewMode.value = 'detail'
}

function navigateDetail(delta: number) {
  if (!pageData.value) return
  const next = detailPageNumber.value + delta
  if (next >= 1 && next <= pageData.value.pages.length) {
    detailPageNumber.value = next
  }
}

function adjustZoom(delta: number) {
  detailZoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, detailZoom.value + delta))
}

function fitPageInView() {
  const scroll = detailScrollRef.value
  if (!scroll) {
    detailZoom.value = ZOOM_DEFAULT
    return
  }
  const img = scroll.querySelector('img')
  if (!(img instanceof HTMLImageElement) || !img.naturalWidth || !img.naturalHeight) {
    detailZoom.value = ZOOM_DEFAULT
    return
  }

  const padding = 24
  const availW = Math.max(scroll.clientWidth - padding, 1)
  const availH = Math.max(scroll.clientHeight - padding, 1)
  const aspect = img.naturalHeight / img.naturalWidth

  const fitWidthZoom = ZOOM_FIT_WIDTH
  const fitHeightZoom = (availH / (availW * aspect)) * 100
  const next = Math.min(fitWidthZoom, fitHeightZoom)

  detailZoom.value = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)))
}

function thumbnailUrl(pageNumber: number): string {
  const chapterId = selectedChapterId.value
  if (!chapterId) {
    return ''
  }
  return pageUrl({
    mangaId: props.mangaId,
    chapterId,
    page: pageNumber,
    via: 'dashboard',
    w: 400
  })
}

function fullSizeUrl(pageNumber: number): string {
  const chapterId = selectedChapterId.value
  if (!chapterId) {
    return ''
  }
  return pageUrl({
    mangaId: props.mangaId,
    chapterId,
    page: pageNumber,
    via: 'dashboard',
    w: 800
  })
}

function onImgError(_e: Event, pageNumber: number) {
  brokenPages.value = new Set([...brokenPages.value, pageNumber])
}

function onFullImgError(e: Event) {
  const img = e.target as HTMLImageElement
  img.alt = 'Failed to load page image'
  img.classList.add('opacity-40')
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
  if (!bytes || bytes <= 0) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>
