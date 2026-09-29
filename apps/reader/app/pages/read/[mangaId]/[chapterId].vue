<template>
  <div class="fixed inset-0 bg-black z-50 flex flex-col min-h-[100dvh] overscroll-none">
    <ReaderOfflineBanner />
    <ReaderConflictBanner
      :current-page="currentPage"
      :scroll-position="currentScrollPosition"
      @resolve="onResolveConflict"
    />
    <!-- Top overlay: controls -->
    <div
      class="absolute top-0 left-0 right-0 z-10 transition-opacity duration-300"
      :class="showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'"
    >
      <div class="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 bg-gradient-to-b from-black/90 to-transparent">
        <ReaderRavenButton
          variant="ghost"
          color="neutral"
          class="text-white hover:bg-white/10"
          icon="i-lucide-arrow-left"
          @click="leaveReader(`/manga/${mangaId}`)"
        />
        <button
          type="button"
          class="text-center text-white text-sm truncate mx-4 font-display min-w-0 flex-1"
          aria-haspopup="dialog"
          :aria-expanded="showChapterPicker"
          aria-controls="chapter-picker"
          @click.stop="openChapterPicker"
        >
          <p class="font-semibold tracking-tight flex items-center justify-center gap-1">
            <span class="truncate">{{ chapterTitle }}</span>
            <UIcon
              name="i-lucide-chevron-down"
              class="size-4 shrink-0 text-white/70"
            />
          </p>
          <p class="text-primary/80 font-mono text-[11px] uppercase tracking-widest">
            Ch. {{ chapterNumber }}
          </p>
        </button>
        <div class="flex items-center gap-1">
          <ReaderDownloadButton
            on-dark
            @pick="openDownloadPicker"
          />
          <ReaderRavenButton
            variant="ghost"
            color="neutral"
            class="text-white hover:bg-white/10"
            icon="i-lucide-flag"
            aria-label="Report a problem with this chapter"
            @click="reportOpen = true"
          />
          <ReaderRavenButton
            variant="ghost"
            color="neutral"
            class="text-white hover:bg-white/10"
            icon="i-lucide-bug"
            aria-label="Report a reader app bug"
            @click="openAppBug"
          />
          <ReaderRavenButton
            variant="ghost"
            color="neutral"
            class="text-white hover:bg-white/10"
            icon="i-lucide-settings"
            @click="showSettings = true"
          />
        </div>
      </div>
    </div>

    <!-- Bottom overlay: page counter + chapter nav -->
    <div
      class="absolute bottom-0 left-0 right-0 z-10 transition-opacity duration-300"
      :class="showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'"
    >
      <div class="flex items-center justify-between px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 to-transparent">
        <ReaderRavenButton
          v-if="prevChapterId"
          variant="ghost"
          color="neutral"
          class="text-white hover:bg-white/10"
          icon="i-lucide-chevron-left"
          @click="goToChapter(prevChapterId)"
        >
          Prev
        </ReaderRavenButton>
        <span v-else />

        <span class="text-white/90 text-sm font-mono tracking-wider tabular-nums">
          {{ currentPage }} / {{ totalPages }}
        </span>

        <ReaderRavenButton
          v-if="nextChapterId"
          variant="ghost"
          color="neutral"
          class="text-white hover:bg-white/10"
          trailing
          icon="i-lucide-chevron-right"
          @click="goToChapter(nextChapterId)"
        >
          Next
        </ReaderRavenButton>
        <span v-else />
      </div>
    </div>

    <LazyReaderSettingsPanel
      v-if="showSettings"
      :open="true"
      :manga-id="mangaId"
      @close="showSettings = false"
    />

    <LazyReaderChapterPickerSheet
      v-if="showChapterPicker"
      :open="true"
      :manga-id="mangaId"
      :chapters="pickerChapters"
      :current-chapter-id="chapterId"
      :read-chapter-ids="readChapterIds"
      :offline-mode="usingOfflineMeta || !isOnline"
      @close="showChapterPicker = false"
      @select="goToChapter"
    />

    <LazyReaderDownloadPickerSheet
      v-if="showDownloadPicker"
      :open="true"
      :manga-id="mangaId"
      :chapters="pickerChapters"
      :current-chapter-id="chapterId"
      on-dark
      @close="showDownloadPicker = false"
    />

    <div
      v-if="mangaPending"
      class="flex-1 flex items-center justify-center text-muted font-mono text-sm"
    >
      Loading chapter...
    </div>

    <div
      v-else-if="readerBlocked"
      class="flex-1 flex flex-col items-center justify-center gap-4 px-6 text-center"
    >
      <UIcon
        name="i-lucide-book-x"
        class="size-12 text-muted"
      />
      <p class="text-muted max-w-sm">
        <template v-if="offlineUnavailable">
          This chapter is not downloaded. Open your downloads to read saved chapters offline.
        </template>
        <template v-else-if="mangaError">
          Could not load this chapter from the archive.
        </template>
        <template v-else>
          This chapter has no pages yet, or it is not in the catalog.
        </template>
      </p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <ReaderRavenButton
          v-if="offlineUnavailable"
          variant="outline"
          color="neutral"
          class="text-white ring-white/30"
          to="/downloads"
        >
          Open downloads
        </ReaderRavenButton>
        <ReaderRavenButton
          variant="outline"
          color="neutral"
          class="text-white ring-white/30"
          :to="`/manga/${mangaId}`"
        >
          Back to manga
        </ReaderRavenButton>
      </div>
    </div>

    <!-- Page images -->
    <div
      v-else
      ref="scrollContainer"
      role="region"
      aria-label="Chapter pages"
      tabindex="0"
      class="flex-1 min-h-0 w-full"
      :style="readingMode.containerStyle.value"
      @click="onStripClick"
      @scroll="onScroll"
    >
      <div
        :class="innerClass"
        :style="pullInnerStyle"
      >
        <div
          v-for="page in totalPages"
          :key="page"
          class="relative"
          :data-page="page"
          :style="readingMode.pageWrapperStyle.value"
        >
          <ReaderPageImage
            :src="pageSrc(page)"
            :page-number="page"
            :active="shouldLoadPage(page, currentPage, totalPages, dataSaver)"
            :priority="page === currentPage ? 'high' : 'low'"
            :width="pageMaxWidth"
            :quality="pageEncodeQuality"
            :sizes="pageSizes"
            :preload="page === currentPage && !dataSaver
              ? { fetchPriority: 'high' }
              : false"
          />
        </div>
      </div>
    </div>

    <ReaderChapterEndPull
      v-if="!readerBlocked && nextChapterId"
      :progress="endPullProgress"
      :axis="pullAxis"
      :settling="endPullSettling"
    />

    <LazyReaderReportProblemModal
      v-if="reportOpen"
      v-model:open="reportOpen"
      :manga-id="mangaId"
      :manga-title="response?.manga?.title"
      :chapter-id="chapterId"
      :chapter-label="chapterTitle || (chapterNumber ? `Ch. ${chapterNumber}` : undefined)"
    />
  </div>
</template>

<script setup lang="ts">
import {
  ChapterStatus,
  Language,
  pageUrl as mediaPageUrl,
  ReadingMode
} from '@skald-scan/shared'
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'
import {
  useDebounceFn,
  useDocumentVisibility,
  useEventListener,
  useIntersectionObserver,
  useTimeoutFn
} from '@vueuse/core'
import type { ChapterCacheMeta } from '~/utils/offline-cache-db'
import { adjacentChapterIds } from '~/utils/chapter-nav'
import type { ChapterEndPullAxis } from '~/utils/chapter-end-pull'
import { shouldLoadPage } from '~/utils/page-load-window'
import {
  captureScrollPosition,
  isHorizontalPagedMode,
  resumePage
} from '~/utils/resume-reading'

definePageMeta({ layout: false })

const route = useRoute()
const mangaId = computed(() => route.params.mangaId as string)
const chapterId = computed(() => route.params.chapterId as string)

const showOverlay = ref(true)
const showSettings = ref(false)
const showChapterPicker = ref(false)
const showDownloadPicker = ref(false)
const reportOpen = ref(false)
const { openReport: openAppBug } = useAppBugReport()
const currentPage = ref(1)
const currentScrollPosition = ref<number | null>(null)
const totalPages = ref(0)
const chapterNumber = ref(0)
const chapterTitle = ref('')
const prevChapterId = ref<string | null>(null)
const nextChapterId = ref<string | null>(null)
const scrollContainer = ref<HTMLElement | null>(null)
const usingOfflineMeta = ref(false)
const offlineUnavailable = ref(false)
const offlinePickerChapters = ref<ChapterSummary[]>([])
const readChapterIds = ref(new Set<string>())

const pageEls = shallowRef<HTMLElement[]>([])
const pageRatios = new Map<number, number>()
let restoreGuardUntil = 0

const overlayPinned = computed(() =>
  showSettings.value || showChapterPicker.value || showDownloadPicker.value
)

const { start: scheduleOverlayHide, stop: cancelOverlayHide } = useTimeoutFn(() => {
  showOverlay.value = false
}, 3000, { immediate: false })

function autoHideOverlay() {
  cancelOverlayHide()
  if (overlayPinned.value) return
  scheduleOverlayHide()
}

watch(showOverlay, (v) => {
  if (v) autoHideOverlay()
})

watch(overlayPinned, (pinned) => {
  if (pinned) {
    cancelOverlayHide()
    showOverlay.value = true
    return
  }
  autoHideOverlay()
})

const progressSync = useProgressSync(
  () => mangaId.value,
  () => chapterId.value,
  () => totalPages.value
)
const progressRestoreDone = ref(false)

const { currentPrefs, fetch: fetchPrefs } = useReadingPreferences(() => mangaId.value)
const { isOnline, getCachedChapter, listCachedChapters } = useOfflineCache()
const { loggedIn } = useUserSession()
const catalog = useMemberCatalog()
const {
  pageEncodeQuality,
  pageMaxWidth,
  pageSizes,
  dataSaver
} = useAdaptivePageQuality({
  offline: usingOfflineMeta,
  imageQuality: computed(() => currentPrefs.value.quality),
  chapterKey: computed(() => `${mangaId.value}:${chapterId.value}`)
})

const suggestedMode = computed(() => {
  const raw = response.value?.manga?.suggestedReadingMode
  if (!raw) return null
  return Object.values(ReadingMode).includes(raw as ReadingMode)
    ? raw as ReadingMode
    : null
})

const { effectiveMode } = useEffectiveReadingMode(
  suggestedMode,
  computed(() => currentPrefs.value.readingMode)
)

const readingMode = useReadingMode(
  effectiveMode,
  scrollContainer
)

const innerClass = computed(() => {
  const mode = effectiveMode.value
  if (mode === ReadingMode.RtlPaged || mode === ReadingMode.LtrPaged) {
    return 'flex w-full'
  }
  return 'max-w-4xl mx-auto'
})

useSmartPreload(
  () => mangaId.value,
  nextChapterId,
  computed(() => currentPrefs.value.precacheEnabled),
  currentPage,
  totalPages
)

const { language, init: initLanguage } = useReaderLanguage()
await initLanguage()

const { data: response, pending: mangaPending, error: mangaError } = await useFetch<{
  manga: MangaFull
  chapters: ChapterSummary[]
}>(
  () => dashboardApi(`/manga/${mangaId.value}`),
  {
    query: computed(() => ({ lang: language.value }))
  }
)

useSeoMeta({
  title: () => (
    chapterTitle.value
      ? `${chapterTitle.value} · Ch. ${chapterNumber.value}`
      : 'Reading'
  ),
  description: () => (
    response.value?.manga?.title
      ? `Reading ${response.value.manga.title}${chapterNumber.value ? ` chapter ${chapterNumber.value}` : ''} on Skald Scan.`
      : 'Reading on Skald Scan.'
  ),
  robots: 'noindex, nofollow'
})

const pickerChapters = computed((): ChapterSummary[] => {
  if (response.value?.chapters?.length) {
    return response.value.chapters.filter(c => c.pagesCount > 0)
  }
  return offlinePickerChapters.value
})

function chaptersToSummary(siblings: ChapterCacheMeta[]): ChapterSummary[] {
  return siblings.map(meta => ({
    id: meta.chapterId,
    title: meta.chapterTitle ?? 'Chapter',
    chapterNumber: meta.chapterNumber ?? 0,
    pagesCount: meta.pagesCount ?? 0,
    language: Object.values(Language).includes(meta.language as Language)
      ? meta.language as Language
      : Language.En,
    status: ChapterStatus.Available
  }))
}

function applyChapterNav(list: ChapterNavSource[], currentId: string) {
  const { prevId, nextId, index } = adjacentChapterIds(list, currentId)
  prevChapterId.value = prevId
  nextChapterId.value = nextId
  return index
}

type ChapterNavSource = { id: string, chapterNumber: number }

function applyOfflineMeta(meta: ChapterCacheMeta, siblings: ChapterCacheMeta[]) {
  usingOfflineMeta.value = true
  offlineUnavailable.value = false
  chapterNumber.value = meta.chapterNumber ?? 0
  chapterTitle.value = meta.chapterTitle ?? 'Chapter'
  totalPages.value = Math.max(0, meta.pagesCount ?? 0)
  offlinePickerChapters.value = chaptersToSummary(siblings)
  applyChapterNav(
    siblings.map(c => ({ id: c.chapterId, chapterNumber: c.chapterNumber ?? 0 })),
    meta.chapterId
  )
}

async function hydrateFromOfflineCache() {
  const meta = await getCachedChapter(mangaId.value, chapterId.value)
  if (!meta) {
    usingOfflineMeta.value = false
    offlineUnavailable.value = !isOnline.value
    totalPages.value = 0
    offlinePickerChapters.value = []
    return
  }

  const siblings = (await listCachedChapters()).filter(c => c.mangaId === mangaId.value)
  applyOfflineMeta(meta, siblings)
}

watchEffect(() => {
  const chapters = response.value?.chapters
  if (!chapters?.length) return

  usingOfflineMeta.value = false
  offlineUnavailable.value = false
  offlinePickerChapters.value = []

  const idx = applyChapterNav(chapters, chapterId.value)
  if (idx === -1) {
    totalPages.value = 0
    return
  }

  const chapter = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)[idx]
  if (!chapter) return

  chapterNumber.value = chapter.chapterNumber
  chapterTitle.value = chapter.title
  totalPages.value = Math.max(0, chapter.pagesCount)
})

watch([mangaError, mangaPending, chapterId], async () => {
  if (mangaPending.value) return
  if (!mangaError.value && response.value?.chapters?.length) return
  await hydrateFromOfflineCache()
}, { immediate: true })

const readerBlocked = computed(() => {
  if (mangaPending.value) return false
  if (usingOfflineMeta.value && totalPages.value > 0) return false
  return mangaError.value || totalPages.value === 0
})

const pullAxis = computed<ChapterEndPullAxis>(() =>
  isHorizontalPagedMode(effectiveMode.value) ? 'x' : 'y'
)

const {
  progress: endPullProgress,
  contentTransform,
  settling: endPullSettling,
  resetPull
} = useChapterEndPull({
  container: scrollContainer,
  axis: pullAxis,
  enabled: computed(() =>
    Boolean(nextChapterId.value) && !readerBlocked.value && !overlayPinned.value
  ),
  onCommit: () => {
    void goToChapter(nextChapterId.value)
  }
})

const pullInnerStyle = computed(() => ({
  transform: contentTransform.value,
  transition: endPullSettling.value
    ? 'transform 0.28s cubic-bezier(0.16, 1, 0.3, 1)'
    : 'none',
  willChange: contentTransform.value ? 'transform' : undefined
}))

function pageSrc(page: number): string {
  return mediaPageUrl({
    mangaId: mangaId.value,
    chapterId: chapterId.value,
    page,
    via: 'reader'
  })
}

function liveScrollPosition(): number | null {
  const el = scrollContainer.value
  if (!el) return currentScrollPosition.value
  return captureScrollPosition(el, isHorizontalPagedMode(effectiveMode.value))
}

function pickVisiblePage() {
  if (!progressRestoreDone.value) return
  let bestPage = 0
  let bestRatio = 0
  for (const [page, ratio] of pageRatios) {
    if (ratio > bestRatio) {
      bestRatio = ratio
      bestPage = page
    }
  }
  if (bestPage <= 0 || bestRatio <= 0) return
  if (Date.now() < restoreGuardUntil && Math.abs(bestPage - currentPage.value) > 2) {
    return
  }
  currentPage.value = bestPage
  const scroll = liveScrollPosition()
  currentScrollPosition.value = scroll
  progressSync.onPageChange(bestPage, scroll)
}

function collectPageEls() {
  pageRatios.clear()
  const root = scrollContainer.value
  pageEls.value = root
    ? [...root.querySelectorAll<HTMLElement>('[data-page]')]
    : []
}

useIntersectionObserver(
  pageEls,
  (entries) => {
    for (const entry of entries) {
      const page = Number((entry.target as HTMLElement).dataset.page)
      if (!Number.isFinite(page) || page <= 0) continue
      pageRatios.set(page, entry.isIntersecting ? entry.intersectionRatio : 0)
    }
    pickVisiblePage()
  },
  {
    root: scrollContainer,
    threshold: [0, 0.25, 0.5, 0.75, 1]
  }
)

watch([totalPages, readerBlocked], async () => {
  await nextTick()
  collectPageEls()
})

function onStripClick() {
  if (overlayPinned.value) return
  if (endPullProgress.value > 0.05) return
  showOverlay.value = !showOverlay.value
}

const onScroll = useDebounceFn(() => {
  currentScrollPosition.value = liveScrollPosition()
}, 150)

async function onResolveConflict(useServer: boolean) {
  const result = await progressSync.resolveConflict(
    currentPage.value,
    currentScrollPosition.value,
    useServer
  )
  if (useServer && result) {
    applyRestoredProgress(result)
  }
}

function scrollToPage(page: number) {
  const el = scrollContainer.value?.querySelector(`[data-page="${page}"]`)
  el?.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'start' } as ScrollOptions)
}

function applyRestoredProgress(saved: { lastPageRead: number, scrollPosition: number | null }) {
  if (!Number.isFinite(saved.lastPageRead) || saved.lastPageRead < 1) {
    return
  }
  const page = resumePage(saved.lastPageRead, totalPages.value || saved.lastPageRead)
  currentPage.value = page
  restoreGuardUntil = Date.now() + 600
  nextTick(() => {
    requestAnimationFrame(() => {
      scrollToPage(page)
    })
  })
}

function openChapterPicker() {
  showChapterPicker.value = true
  showOverlay.value = true
}

function openDownloadPicker() {
  showDownloadPicker.value = true
  showOverlay.value = true
}

async function goToChapter(id: string | null) {
  if (!id) return
  showChapterPicker.value = false
  showDownloadPicker.value = false
  if (id === chapterId.value) return
  void progressSync.flush()
  await navigateTo(`/read/${mangaId.value}/${id}`)
}

async function leaveReader(path: string) {
  void progressSync.flush()
  await navigateTo(path)
}

async function loadReadMarks() {
  if (!loggedIn.value) {
    readChapterIds.value = new Set()
    return
  }
  try {
    const data = await catalog.getProgress<{
      progress: Array<{ chapterId: string, read: boolean }>
    }>(mangaId.value)
    readChapterIds.value = new Set(
      (data?.progress ?? []).filter(row => row.read).map(row => row.chapterId)
    )
  } catch {
    readChapterIds.value = new Set()
  }
}

onMounted(async () => {
  const mId = mangaId.value
  const cId = chapterId.value
  const gate = canReadChapter(mId, cId)
  if (!gate.allowed) {
    navigateTo(`/manga/${mId}`)
    return
  }

  try {
    await fetchPrefs()
    await loadReadMarks()

    const saved = await progressSync.restoreProgress()
    if (saved) applyRestoredProgress(saved)
  } catch (err) {
    console.error('Reader init failed', err)
  } finally {
    await nextTick()
    collectPageEls()
    progressRestoreDone.value = true
  }
})

useEventListener('keydown', (e: KeyboardEvent) => {
  if (showSettings.value || showChapterPicker.value || showDownloadPicker.value) return
  const action = readingMode.handleKey(e, {
    currentPage: currentPage.value,
    totalPages: totalPages.value,
    mode: effectiveMode.value
  })
  if (action !== 'none') e.preventDefault()
  switch (action) {
    case 'prev-chapter':
      void goToChapter(prevChapterId.value)
      break
    case 'next-chapter':
      void goToChapter(nextChapterId.value)
      break
    case 'prev-page':
      if (currentPage.value > 1) scrollToPage(currentPage.value - 1)
      break
    case 'next-page':
      if (currentPage.value < totalPages.value) {
        scrollToPage(currentPage.value + 1)
      } else {
        void goToChapter(nextChapterId.value)
      }
      break
    case 'none':
      break
    default: {
      const _exhaustive: never = action
      void _exhaustive
    }
  }
})

useEventListener('pagehide', () => {
  void progressSync.flush()
})

const visibility = useDocumentVisibility()
watch(visibility, (state) => {
  if (state === 'hidden') {
    void progressSync.flush()
  }
})

watch(chapterId, async () => {
  progressRestoreDone.value = false
  currentPage.value = 1
  currentScrollPosition.value = null
  resetPull()
  try {
    const saved = await progressSync.restoreProgress()
    if (saved) applyRestoredProgress(saved)
  } finally {
    await nextTick()
    collectPageEls()
    progressRestoreDone.value = true
  }
})

onUnmounted(() => {
  progressSync.destroy()
})

autoHideOverlay()
</script>
