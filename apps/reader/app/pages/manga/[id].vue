<template>
  <UContainer class="py-4 md:py-8 space-y-6 md:space-y-8">
    <nav class="flex items-center gap-2 font-mono text-xs uppercase tracking-wide text-muted">
      <NuxtLink
        to="/browse"
        class="hover:text-primary transition-colors"
      >
        Catalog
      </NuxtLink>
      <UIcon
        name="i-lucide-chevron-right"
        class="w-3.5 h-3.5"
      />
      <span class="text-default truncate">{{ mangaData?.title ?? 'Loading...' }}</span>
    </nav>

    <div
      v-if="pending"
      class="space-y-6"
    >
      <USkeleton class="h-96 clip-cut-sm" />
      <USkeleton class="h-64 clip-cut-sm" />
    </div>

    <UEmpty
      v-else-if="error && !offlineMode"
      icon="i-lucide-alert-circle"
      title="Failed to load manga"
      description="This title could not be fetched from the archive."
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', onClick: () => refresh() }]"
    />

    <UEmpty
      v-else-if="offlineMode && offlineChapters.length === 0"
      icon="i-lucide-wifi-off"
      title="No offline chapters"
      description="You have not downloaded any chapters for this title yet."
      :actions="[{ label: 'Open downloads', icon: 'i-lucide-download', to: '/downloads' }]"
    />

    <template v-else-if="mangaData || offlineMode">
      <ReaderMangaDetailHero
        v-if="mangaData"
        :manga="mangaData"
        :display-cover-url="displayCoverUrl"
        :display-title="displayTitle"
        :logged-in="loggedIn"
        :saved-in-library="savedInLibrary"
        :saving-library="savingLibrary"
        :continue-to="continueTo"
        :continue-label="continueLabel"
        :sign-in-redirect="`/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`"
        @toggle-library="toggleLibrary"
        @report="reportOpen = true"
      />

      <div
        v-else
        class="clip-cut overflow-hidden bg-elevated ring ring-default p-6"
      >
        <h1 class="font-display text-3xl font-bold text-highlighted">
          {{ displayTitle }}
        </h1>
      </div>

      <ReaderMangaChapterList
        :manga-id="mangaData?.id ?? mangaId"
        :chapters="filteredChapters"
        :selected-language="selectedLanguage"
        :language-options="languageOptions"
        :offline-mode="offlineMode"
        :language-fallback="languageFallback"
        :logged-in="loggedIn"
        :read-chapter-ids="readChapterIds"
        :read-count="readCount"
        @language-change="onLanguageChange"
      />
    </template>

    <ReaderReportProblemModal
      v-model:open="reportOpen"
      :manga-id="mangaId"
      :manga-title="displayTitle"
    />
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'
import { Language, ChapterStatus } from '@skald-scan/shared'
import type { ChapterCacheMeta } from '~/utils/offline-cache-db'
import { mangaCoverUrl } from '~/utils/mangaCover'
import { dashboardApi } from '~/utils/dashboardApi'

const route = useRoute()
const mangaId = route.params.id as string

const { loggedIn } = useUserSession()
const catalog = useMemberCatalog()
const { isOnline, listCachedChapters } = useOfflineCache()
const { fetchSavedStatus, setSaved } = useMyLibrary()
const savedInLibrary = ref(false)
const savingLibrary = ref(false)
const reportOpen = ref(false)

type ProgressRow = {
  chapterId: string
  lastPageRead: number
  read: boolean
}

const progressRows = ref<ProgressRow[]>([])

async function refreshSavedStatus() {
  if (!loggedIn.value) {
    savedInLibrary.value = false
    return
  }
  try {
    savedInLibrary.value = await fetchSavedStatus(mangaId)
  } catch {
    savedInLibrary.value = false
  }
}

async function loadProgress() {
  if (!loggedIn.value) {
    progressRows.value = []
    return
  }
  try {
    const data = await catalog.getProgress<{ progress: ProgressRow[] }>(mangaId)
    progressRows.value = data?.progress ?? []
  } catch {
    progressRows.value = []
  }
}

async function toggleLibrary() {
  if (!loggedIn.value || savingLibrary.value) {
    return
  }
  savingLibrary.value = true
  const next = !savedInLibrary.value
  try {
    await setSaved(mangaId, next)
    savedInLibrary.value = next
  } catch {
    // keep prior state
  } finally {
    savingLibrary.value = false
  }
}

onMounted(() => {
  refreshSavedStatus()
  loadProgress()
})

watch(loggedIn, () => {
  refreshSavedStatus()
  loadProgress()
})

const { language: readerLanguage, init: initLanguage, setLanguage } = useReaderLanguage()
await initLanguage()

const routeLang = computed(() => {
  const v = route.query.lang
  return typeof v === 'string' ? v : null
})

const selectedLanguage = computed<string>(() => routeLang.value ?? readerLanguage.value ?? Language.En)

const { data: response, pending, error, refresh } = await useFetch<{ manga: MangaFull, chapters: ChapterSummary[] }>(
  () => dashboardApi(`/manga/${mangaId}`),
  { query: { lang: selectedLanguage } }
)

const offlineChapters = ref<ChapterCacheMeta[]>([])
const offlineMode = computed(() => !isOnline.value)

async function refreshOfflineChapters() {
  const all = await listCachedChapters()
  offlineChapters.value = all
    .filter(c => c.mangaId === mangaId)
    .sort((a, b) => (a.chapterNumber ?? 0) - (b.chapterNumber ?? 0))
}

watch([isOnline, error], () => {
  if (offlineMode.value) {
    refreshOfflineChapters()
  }
}, { immediate: true })

const mangaData = computed(() => response.value?.manga)
const displayTitle = computed(() => {
  if (mangaData.value?.title) return mangaData.value.title
  return offlineChapters.value[0]?.mangaTitle ?? 'Manga'
})
const displayCoverUrl = computed(() => {
  if (mangaData.value) return mangaCoverUrl(mangaData.value.id, mangaData.value.coverUrl)
  const cover = offlineChapters.value[0]?.mangaCoverUrl ?? null
  return mangaCoverUrl(mangaId, cover)
})
const chapters = computed(() => response.value?.chapters ?? [])
const languageFallback = computed(() => Boolean(mangaData.value?.languageFallback))

const filteredChapters = computed((): ChapterSummary[] => {
  if (offlineMode.value) {
    return offlineChapters.value.map((meta: ChapterCacheMeta) => ({
      id: meta.chapterId,
      chapterNumber: meta.chapterNumber ?? 0,
      title: meta.chapterTitle ?? 'Chapter',
      pagesCount: meta.pagesCount ?? 0,
      language: (meta.language ?? Language.En) as ChapterSummary['language'],
      status: ChapterStatus.Available
    }))
  }

  const list = [...chapters.value].sort((a, b) => a.chapterNumber - b.chapterNumber)
  const inLang = list.filter(c => c.language === selectedLanguage.value)
  return inLang.length > 0 ? inLang : list
})

const readChapterIds = computed(() => new Set(
  progressRows.value.filter(row => row.read).map(row => row.chapterId)
))

const readCount = computed(() => readChapterIds.value.size)

const latestProgress = computed(() => {
  if (progressRows.value.length === 0) return null
  const chapterMap = new Map(filteredChapters.value.map((c: ChapterSummary) => [c.id, c]))
  let best: { chapterId: string, chapterNumber: number } | null = null
  for (const row of progressRows.value) {
    const chapter = chapterMap.get(row.chapterId)
    if (!chapter) continue
    if (!best || chapter.chapterNumber > best.chapterNumber) {
      best = { chapterId: row.chapterId, chapterNumber: chapter.chapterNumber }
    }
  }
  return best
})

const continueTo = computed(() => {
  if (latestProgress.value) {
    return `/read/${mangaId}/${latestProgress.value.chapterId}`
  }
  const first = filteredChapters.value[0]
  if (first) {
    return `/read/${mangaId}/${first.id}`
  }
  return undefined
})

const continueLabel = computed(() => {
  if (latestProgress.value) {
    return `Continue Ch.${latestProgress.value.chapterNumber}`
  }
  return 'Start reading'
})

const dashboardOrigin = String(useRuntimeConfig().public.dashboardUrl)

const seoTitle = computed(() => mangaData.value?.title ?? 'Manga')
const seoDesc = computed(() =>
  seoDescription(
    mangaData.value?.description,
    mangaData.value?.title
      ? `Read ${mangaData.value.title} on Skald Scan.`
      : 'Manga details on Skald Scan.'
  )
)
const seoImage = computed(() =>
  mangaData.value
    ? absoluteMangaCoverUrl(mangaData.value.id, mangaData.value.coverUrl, dashboardOrigin)
    : null
)

useSeoMeta({
  title: seoTitle,
  description: seoDesc,
  ogTitle: seoTitle,
  ogDescription: seoDesc,
  ogImage: seoImage,
  ogType: 'book',
  twitterCard: 'summary_large_image',
  twitterImage: seoImage
})

useSchemaOrg([
  defineWebPage({
    name: () => seoTitle.value,
    description: () => seoDesc.value,
    image: () => seoImage.value ?? undefined
  }),
  defineBreadcrumb({
    itemListElement: () => {
      const m = mangaData.value
      return [
        { name: 'Home', item: '/' },
        { name: 'Catalog', item: '/browse' },
        ...(m ? [{ name: m.title, item: `/manga/${m.id}` }] : [])
      ]
    }
  }),
  defineBook({
    name: () => seoTitle.value,
    description: () => seoDesc.value,
    url: () => (mangaData.value ? `/manga/${mangaData.value.id}` : undefined),
    image: () => seoImage.value ?? undefined,
    author: () => {
      const author = mangaData.value?.author
      return author ? { name: author } : undefined
    },
    datePublished: () => (
      mangaData.value?.createdAt
        ? new Date(mangaData.value.createdAt).toISOString()
        : undefined
    ),
    dateModified: () => (
      mangaData.value?.updatedAt
        ? new Date(mangaData.value.updatedAt).toISOString()
        : undefined
    )
  })
])

const languageOptions = computed(() => {
  const available = new Set<string>(mangaData.value?.availableLanguages ?? [])
  available.add(selectedLanguage.value)
  available.add(Language.En)
  return [...available].map(code => ({ label: code.toUpperCase(), value: code }))
})

async function onLanguageChange(next: string): Promise<void> {
  await setLanguage(next)
  await refresh()
}
</script>
