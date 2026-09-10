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
          @click="navigateTo(`/manga/${mangaId}`)"
        />
        <div class="text-center text-white text-sm truncate mx-4 font-display">
          <p class="font-semibold tracking-tight">
            {{ chapterTitle }}
          </p>
          <p class="text-primary/80 font-mono text-[11px] uppercase tracking-widest">
            Ch. {{ chapterNumber }}
          </p>
        </div>
        <div class="flex items-center gap-1">
          <ReaderDownloadButton
            :manga-id="mangaId"
            :chapter-id="chapterId"
            on-dark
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
          @click="navigateTo(`/read/${mangaId}/${prevChapterId}`)"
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
          @click="navigateTo(`/read/${mangaId}/${nextChapterId}`)"
        >
          Next
        </ReaderRavenButton>
        <span v-else />
      </div>
    </div>

    <ReaderSettingsPanel
      :open="showSettings"
      :manga-id="mangaId"
      @close="showSettings = false"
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
      class="flex-1 min-h-0 w-full"
      :style="readingMode.containerStyle.value"
      @click="showOverlay = !showOverlay"
      @scroll="onScroll"
    >
      <div :class="innerClass">
        <div
          v-for="page in totalPages"
          :key="page"
          class="relative"
          :data-page="page"
          :style="readingMode.pageWrapperStyle.value"
        >
          <ReaderPageImage
            :src="pageUrl(page)"
            :page-number="page"
            @visible="onPageVisible"
          />
        </div>
      </div>
    </div>

    <ReaderReportProblemModal
      v-model:open="reportOpen"
      :manga-id="mangaId"
      :manga-title="response?.manga?.title"
      :chapter-id="chapterId"
      :chapter-label="chapterTitle || (chapterNumber ? `Ch. ${chapterNumber}` : undefined)"
    />
  </div>
</template>

<script setup lang="ts">
import { ImageQuality, pageUrl as mediaPageUrl, MEDIA_QUALITY_WIDTHS, ReadingMode } from '@skald-scan/shared'
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'
import type { ChapterCacheMeta } from '~/utils/offline-cache-db'

definePageMeta({ layout: false })

const route = useRoute()
const mangaId = computed(() => route.params.mangaId as string)
const chapterId = computed(() => route.params.chapterId as string)

const showOverlay = ref(true)
const showSettings = ref(false)
const reportOpen = ref(false)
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

let overlayTimer: ReturnType<typeof setTimeout> | null = null
let scrollTimer: ReturnType<typeof setTimeout> | null = null
let keyHandler: ((e: KeyboardEvent) => void) | null = null

function autoHideOverlay() {
  if (overlayTimer) clearTimeout(overlayTimer)
  overlayTimer = setTimeout(() => {
    showOverlay.value = false
  }, 3000)
}

watch(showOverlay, (v) => {
  if (v) autoHideOverlay()
})

const progressSync = useProgressSync(
  () => mangaId.value,
  () => chapterId.value,
  () => totalPages.value
)
const progressRestoreDone = ref(false)

const { currentPrefs, fetch: fetchPrefs } = useReadingPreferences(() => mangaId.value)
const { isOnline, getCachedChapter, listCachedChapters } = useOfflineCache()
const { pageEncodeQuality } = useAdaptivePageQuality({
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
  computed(() => currentPrefs.value.precacheEnabled)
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

function applyOfflineMeta(meta: ChapterCacheMeta, siblings: ChapterCacheMeta[]) {
  usingOfflineMeta.value = true
  offlineUnavailable.value = false
  chapterNumber.value = meta.chapterNumber ?? 0
  chapterTitle.value = meta.chapterTitle ?? 'Chapter'
  totalPages.value = Math.max(0, meta.pagesCount ?? 0)

  const sorted = [...siblings].sort((a, b) => (a.chapterNumber ?? 0) - (b.chapterNumber ?? 0))
  const idx = sorted.findIndex(c => c.chapterId === meta.chapterId)
  prevChapterId.value = idx > 0 ? sorted[idx - 1]?.chapterId ?? null : null
  nextChapterId.value = idx < sorted.length - 1 ? sorted[idx + 1]?.chapterId ?? null : null
}

async function hydrateFromOfflineCache() {
  const meta = await getCachedChapter(mangaId.value, chapterId.value)
  if (!meta) {
    usingOfflineMeta.value = false
    offlineUnavailable.value = !isOnline.value
    totalPages.value = 0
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

  const sorted = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
  const idx = sorted.findIndex(c => c.id === chapterId.value)
  if (idx === -1) {
    totalPages.value = 0
    return
  }

  const chapter = sorted[idx]
  if (!chapter) return

  chapterNumber.value = chapter.chapterNumber
  chapterTitle.value = chapter.title
  totalPages.value = Math.max(0, chapter.pagesCount)
  prevChapterId.value = idx > 0 ? sorted[idx - 1]?.id ?? null : null
  nextChapterId.value = idx < sorted.length - 1 ? sorted[idx + 1]?.id ?? null : null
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

function pageUrl(page: number): string {
  const w = usingOfflineMeta.value
    ? MEDIA_QUALITY_WIDTHS[ImageQuality.Standard]
    : (MEDIA_QUALITY_WIDTHS[currentPrefs.value.quality] ?? MEDIA_QUALITY_WIDTHS[ImageQuality.Standard])
  const q = pageEncodeQuality.value
  return mediaPageUrl({
    mangaId: mangaId.value,
    chapterId: chapterId.value,
    page,
    via: 'reader',
    w,
    ...(q != null ? { q } : {})
  })
}

function onPageVisible(page: number) {
  if (!progressRestoreDone.value) return
  currentPage.value = page
  progressSync.onPageChange(page, currentScrollPosition.value)
}

function onScroll() {
  const el = scrollContainer.value
  if (!el) return
  if (scrollTimer) clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => {
    currentScrollPosition.value = el.scrollTop
  }, 150)
}

async function onResolveConflict(useServer: boolean) {
  const result = await progressSync.resolveConflict(
    currentPage.value,
    currentScrollPosition.value,
    useServer
  )
  if (useServer && result) {
    currentPage.value = result.lastPageRead
    nextTick(() => {
      if (result.scrollPosition != null && scrollContainer.value) {
        scrollContainer.value.scrollTop = result.scrollPosition
      } else {
        scrollToPage(result.lastPageRead)
      }
    })
  }
}

function scrollToPage(page: number) {
  const el = scrollContainer.value?.querySelector(`[data-page="${page}"]`)
  el?.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'start' } as ScrollOptions)
}

function applyRestoredProgress(saved: { lastPageRead: number, scrollPosition: number | null }) {
  if (saved.lastPageRead > 1 && saved.lastPageRead <= totalPages.value) {
    currentPage.value = saved.lastPageRead
    nextTick(() => {
      if (saved.scrollPosition != null && scrollContainer.value) {
        scrollContainer.value.scrollTop = saved.scrollPosition
      } else {
        scrollToPage(saved.lastPageRead)
      }
    })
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
    // Fetch reading preferences (server or localStorage)
    await fetchPrefs()

    // Restore reading position — server for authed, localStorage for guests
    const saved = await progressSync.restoreProgress()
    if (saved) applyRestoredProgress(saved)
  } catch (err) {
    console.error('Reader init failed', err)
  } finally {
    progressRestoreDone.value = true
  }

  // Keyboard handler — guarded against settings panel being open
  keyHandler = (e: KeyboardEvent) => {
    if (showSettings.value) return
    const action = readingMode.handleKey(e, {
      currentPage: currentPage.value,
      totalPages: totalPages.value,
      mode: effectiveMode.value
    })
    if (action !== 'none') e.preventDefault()
    switch (action) {
      case 'prev-chapter':
        if (prevChapterId.value) navigateTo(`/read/${mangaId.value}/${prevChapterId.value}`)
        break
      case 'next-chapter':
        if (nextChapterId.value) navigateTo(`/read/${mangaId.value}/${nextChapterId.value}`)
        break
      case 'prev-page':
        if (currentPage.value > 1) scrollToPage(currentPage.value - 1)
        break
      case 'next-page':
        if (currentPage.value < totalPages.value) scrollToPage(currentPage.value + 1)
        break
    }
  }
  window.addEventListener('keydown', keyHandler)
})

// Restore progress on cross-chapter navigation (keyboard prev/next)
watch(chapterId, async () => {
  progressRestoreDone.value = false
  currentPage.value = 1
  currentScrollPosition.value = null
  try {
    const saved = await progressSync.restoreProgress()
    if (saved) applyRestoredProgress(saved)
  } finally {
    progressRestoreDone.value = true
  }
})

onUnmounted(() => {
  if (keyHandler) window.removeEventListener('keydown', keyHandler)
  progressSync.destroy()
  if (overlayTimer) clearTimeout(overlayTimer)
  if (scrollTimer) clearTimeout(scrollTimer)
})

autoHideOverlay()
</script>
