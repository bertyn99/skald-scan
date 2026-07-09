<template>
  <div class="fixed inset-0 bg-black z-50 flex flex-col">
    <ReaderOfflineBanner />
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

    <!-- Page images -->
    <div
      ref="scrollContainer"
      class="flex-1 overflow-y-auto"
      @click="showOverlay = !showOverlay"
    >
      <div class="max-w-4xl mx-auto">
        <div
          v-for="page in totalPages"
          :key="page"
          class="relative"
          :data-page="page"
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
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'

definePageMeta({ layout: false })

const route = useRoute()
const mangaId = route.params.mangaId as string
const chapterId = route.params.chapterId as string

useHead({ title: 'Reading — Skald Scan' })

const showOverlay = ref(true)
const currentPage = ref(1)
const totalPages = ref(0)
const chapterNumber = ref(0)
const chapterTitle = ref('')
const prevChapterId = ref<string | null>(null)
const nextChapterId = ref<string | null>(null)
const scrollContainer = ref<HTMLElement | null>(null)

let overlayTimer: ReturnType<typeof setTimeout> | null = null

function autoHideOverlay() {
  if (overlayTimer) clearTimeout(overlayTimer)
  overlayTimer = setTimeout(() => { showOverlay.value = false }, 3000)
}

watch(showOverlay, (v) => {
  if (v) autoHideOverlay()
})

const { loggedIn } = useAuthSession()
const { authedFetch } = useAuthedFetch()

const progressSync = useProgressSync(
  () => mangaId,
  () => chapterId,
  () => totalPages.value
)

const { data: response } = await useFetch<{ manga: MangaFull, chapters: ChapterSummary[] }>(dashboardApi(`/manga/${mangaId}`))

// Progress — guests start at page 1. Authenticated users fetch saved position on mount.
const progressData = ref<{ lastPageRead: number, chapterId: string }>({ lastPageRead: 1, chapterId })

// Wait for chapter data, then find current chapter and set state
watchEffect(() => {
  const chapters = response.value?.chapters
  if (!chapters) return
  const sorted = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
  const idx = sorted.findIndex(c => c.id === chapterId)
  if (idx === -1) return

  const chapter = sorted[idx]
  if (!chapter) return

  chapterNumber.value = chapter.chapterNumber
  chapterTitle.value = chapter.title
  totalPages.value = chapter.pagesCount
  prevChapterId.value = idx > 0 ? sorted[idx - 1]?.id ?? null : null
  nextChapterId.value = idx < sorted.length - 1 ? sorted[idx + 1]?.id ?? null : null
})

function pageUrl(page: number): string {
  const width = import.meta.client && window.innerWidth <= 768 ? 400 : 800
  return `/api/pages/${mangaId}/${chapterId}/${page}?w=${width}`
}

function onPageVisible(page: number) {
  currentPage.value = page
  progressSync.onPageChange(page)
}

function scrollToPage(page: number) {
  const el = scrollContainer.value?.querySelector(`[data-page="${page}"]`)
  el?.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
}

onMounted(async () => {
  const gate = canReadChapter(mangaId, chapterId)
  if (!gate.allowed) {
    navigateTo(`/manga/${mangaId}`)
    return
  }

  // Resume from saved position — authenticated users only
  if (loggedIn.value) {
    try {
      const saved = await authedFetch<{ lastPageRead: number, chapterId: string }>(
        dashboardApi(`/reading-progress/${mangaId}`)
      )
      if (saved && saved.chapterId === chapterId && saved.lastPageRead > 1 && saved.lastPageRead <= totalPages.value) {
        progressData.value = saved
        currentPage.value = saved.lastPageRead
        nextTick(() => scrollToPage(saved.lastPageRead))
      }
    } catch {
      // Silent fail — progress fetch is non-critical
    }
  }

  const handler = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' && prevChapterId.value) {
      navigateTo(`/read/${mangaId}/${prevChapterId.value}`)
    } else if (e.key === 'ArrowRight' && nextChapterId.value) {
      navigateTo(`/read/${mangaId}/${nextChapterId.value}`)
    }
  }
  window.addEventListener('keydown', handler)
  onUnmounted(() => {
    window.removeEventListener('keydown', handler)
    progressSync.destroy()
  })
})

autoHideOverlay()
</script>
