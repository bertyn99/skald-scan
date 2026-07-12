<template>
  <div class="fixed inset-0 bg-black z-50 flex flex-col">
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
      <div class="flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 to-transparent corners">
        <ReaderRavenButton
          variant="ghost"
          color="neutral"
          class="text-white hover:bg-white/10"
          icon="i-lucide-arrow-left"
          @click="navigateTo(`/manga/${mangaId}`)"
        />
        <div class="text-center text-white text-sm truncate mx-4">
          <p class="font-medium">
            {{ chapterTitle }}
          </p>
          <p class="text-white/60 text-xs">
            Ch. {{ chapterNumber }}
          </p>
        </div>
        <div class="flex items-center gap-1">
          <ReaderDownloadButton
            :manga-id="mangaId"
            :chapter-id="chapterId"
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
      <div class="flex items-center justify-between px-4 py-3 bg-gradient-to-t from-black/80 to-transparent corners">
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

        <span class="text-white text-sm font-mono">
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

    <!-- Page images -->
    <div
      ref="scrollContainer"
      class="flex-1"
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
  </div>
</template>

<script setup lang="ts">
import { ReadingMode } from '@skald-scan/shared'
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'

definePageMeta({ layout: false })

const route = useRoute()
const mangaId = computed(() => route.params.mangaId as string)
const chapterId = computed(() => route.params.chapterId as string)

useHead({ title: 'Reading — Skald Scan' })

const showOverlay = ref(true)
const showSettings = ref(false)
const currentPage = ref(1)
const currentScrollPosition = ref<number | null>(null)
const totalPages = ref(0)
const chapterNumber = ref(0)
const chapterTitle = ref('')
const prevChapterId = ref<string | null>(null)
const nextChapterId = ref<string | null>(null)
const scrollContainer = ref<HTMLElement | null>(null)

let overlayTimer: ReturnType<typeof setTimeout> | null = null
let scrollTimer: ReturnType<typeof setTimeout> | null = null
let keyHandler: ((e: KeyboardEvent) => void) | null = null

function autoHideOverlay() {
  if (overlayTimer) clearTimeout(overlayTimer)
  overlayTimer = setTimeout(() => { showOverlay.value = false }, 3000)
}

watch(showOverlay, (v) => {
  if (v) autoHideOverlay()
})

const progressSync = useProgressSync(
  () => mangaId.value,
  () => chapterId.value,
  () => totalPages.value
)

const { currentPrefs, fetch: fetchPrefs } = useReadingPreferences(() => mangaId.value)

const { data: response } = await useFetch<{ manga: MangaFull, chapters: ChapterSummary[] }>(
  () => dashboardApi(`/manga/${mangaId.value}`)
)

// Reactive on chapterId — re-runs on cross-chapter navigation
watchEffect(() => {
  const chapters = response.value?.chapters
  if (!chapters) return
  const sorted = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
  const idx = sorted.findIndex(c => c.id === chapterId.value)
  if (idx === -1) return

  const chapter = sorted[idx]
  if (!chapter) return

  chapterNumber.value = chapter.chapterNumber
  chapterTitle.value = chapter.title
  totalPages.value = chapter.pagesCount
  prevChapterId.value = idx > 0 ? sorted[idx - 1]?.id ?? null : null
  nextChapterId.value = idx < sorted.length - 1 ? sorted[idx + 1]?.id ?? null : null
})

const readingMode = useReadingMode(
  computed(() => currentPrefs.value.readingMode),
  scrollContainer
)

const innerClass = computed(() => {
  const mode = currentPrefs.value.readingMode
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

function pageUrl(page: number): string {
  const qualityWidth: Record<string, number> = { low: 400, standard: 800, high: 1200 }
  const w = qualityWidth[currentPrefs.value.quality] ?? 800
  return `/api/pages/${mangaId.value}/${chapterId.value}/${page}?w=${w}`
}

function onPageVisible(page: number) {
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
  }

  // Keyboard handler — guarded against settings panel being open
  keyHandler = (e: KeyboardEvent) => {
    if (showSettings.value) return
    const action = readingMode.handleKey(e, {
      currentPage: currentPage.value,
      totalPages: totalPages.value,
      mode: currentPrefs.value.readingMode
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
  currentPage.value = 1
  currentScrollPosition.value = null
  const saved = await progressSync.restoreProgress()
  if (saved) applyRestoredProgress(saved)
})

onUnmounted(() => {
  if (keyHandler) window.removeEventListener('keydown', keyHandler)
  progressSync.destroy()
  if (overlayTimer) clearTimeout(overlayTimer)
  if (scrollTimer) clearTimeout(scrollTimer)
})

autoHideOverlay()
</script>
