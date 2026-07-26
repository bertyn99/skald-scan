<template>
  <UContainer class="py-8 space-y-8">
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
      <div class="flex gap-6 flex-col md:flex-row">
        <USkeleton class="w-48 h-72 rounded-sm shrink-0 mx-auto md:mx-0" />
        <div class="flex-1 space-y-3">
          <USkeleton class="h-8 w-2/3" />
          <USkeleton class="h-4 w-1/3" />
          <USkeleton class="h-24 w-full" />
        </div>
      </div>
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
      <div class="flex flex-col md:flex-row gap-8 md:gap-10">
        <div class="shrink-0 mx-auto md:mx-0">
          <div class="corners scanline relative w-[11rem] sm:w-[13rem] md:w-[14rem] max-w-[45vw] overflow-hidden bg-hud aspect-[2/3]">
            <span class="corner-tr" />
            <span class="corner-bl" />
            <img
              v-if="displayCoverUrl"
              :src="displayCoverUrl"
              :alt="displayTitle"
              class="absolute inset-0 w-full h-full object-cover"
            >
            <div
              v-else
              class="absolute inset-0 flex items-center justify-center dot-grid text-primary/20"
            >
              <UIcon
                name="i-lucide-image"
                class="w-10 h-10"
              />
            </div>
            <div class="cover-grid" />
          </div>
        </div>

        <div class="flex-1 min-w-0 space-y-5">
          <div class="flex items-start justify-between gap-4 flex-wrap">
            <div class="space-y-2 min-w-0">
              <h1 class="font-display text-3xl md:text-4xl font-bold tracking-tight text-highlighted">
                {{ displayTitle }}
              </h1>
              <div
                v-if="mangaData?.author"
                class="text-sm text-muted"
              >
                <UIcon
                  name="i-lucide-user"
                  class="w-4 h-4 inline mr-1"
                />
                {{ mangaData.author }}
                <span v-if="mangaData.artist && mangaData.artist !== mangaData.author">
                  · Art: {{ mangaData.artist }}
                </span>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <ReaderLikeButton
                v-if="mangaData"
                :manga-id="mangaData.id"
              />
              <UButton
                v-if="loggedIn"
                icon="i-lucide-star"
                :color="savedInLibrary ? 'primary' : 'neutral'"
                :variant="savedInLibrary ? 'solid' : 'outline'"
                square
                :loading="savingLibrary"
                :aria-label="savedInLibrary ? 'Remove from my library' : 'Add to my library'"
                @click="toggleLibrary"
              />
              <UButton
                v-else
                icon="i-lucide-star"
                variant="outline"
                color="neutral"
                square
                aria-label="Sign in to save to my library"
                :to="`/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`"
              />
              <ReaderStatusBadge
                v-if="mangaData"
                :status="mangaData.status"
                size="md"
              />
            </div>
          </div>

          <p
            v-if="mangaData?.description"
            class="text-sm text-muted leading-relaxed max-w-[65ch]"
          >
            {{ mangaData.description }}
          </p>

          <div
            v-if="mangaData"
            class="flex flex-wrap items-center gap-4 font-mono text-xs uppercase tracking-wide text-muted"
          >
            <span>{{ mangaData.chapterCount }} chapters</span>
            <span>Updated {{ formatDate(mangaData.updatedAt) }}</span>
          </div>

          <div
            v-if="mangaData?.tags"
            class="flex flex-wrap gap-1.5"
          >
            <UBadge
              v-for="tag in parseTags(mangaData.tags)"
              :key="tag"
              variant="outline"
              color="neutral"
              size="xs"
            >
              {{ tag }}
            </UBadge>
          </div>

          <div
            v-if="filteredChapters[0]"
            class="pt-2"
          >
            <ReaderRavenButton
              :to="`/read/${mangaData?.id ?? mangaId}/${filteredChapters[0].id}`"
              color="primary"
              icon="i-lucide-book-open"
              glow
            >
              Start reading
            </ReaderRavenButton>
          </div>
        </div>
      </div>

      <USeparator />

      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-3">
            <div
              class="section-accent"
              aria-hidden="true"
            />
            <h2 class="font-display text-xl font-semibold text-highlighted">
              Chapters
            </h2>
            <span class="font-mono text-xs text-muted">{{ filteredChapters.length }}</span>
          </div>

          <div class="flex items-center gap-2">
            <span class="font-mono text-[10px] uppercase tracking-widest text-muted">Language</span>
            <USelect
              :model-value="selectedLanguage"
              :items="languageOptions"
              size="xs"
              class="w-28"
              @update:model-value="onLanguageChange"
            />
          </div>
        </div>

        <UAlert
          v-if="offlineMode"
          color="neutral"
          variant="subtle"
          icon="i-lucide-wifi-off"
          title="Offline mode"
          description="Showing downloaded chapters only."
        />

        <UAlert
          v-else-if="languageFallback"
          color="neutral"
          variant="subtle"
          icon="i-lucide-languages"
          title="Translation unavailable"
          description="No metadata for this language yet - showing English."
        />

        <UEmpty
          v-if="filteredChapters.length === 0"
          icon="i-lucide-list"
          title="No chapters"
          :description="`No chapters available in ${selectedLanguage.toUpperCase()} yet.`"
          size="md"
        />

        <div
          v-else
          class="divide-y divide-default ring ring-default bg-elevated/40 clip-cut-sm overflow-hidden"
        >
          <div
            v-for="chapter in filteredChapters"
            :key="chapter.id"
            class="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/60 transition-colors border-l-2 border-transparent hover:border-primary"
          >
            <NuxtLink
              :to="`/read/${mangaData?.id ?? mangaId}/${chapter.id}`"
              class="flex flex-1 items-center gap-3 min-w-0 group"
            >
              <span class="font-mono text-sm text-muted w-10 shrink-0">{{ chapter.chapterNumber }}</span>
              <span class="text-sm font-medium truncate group-hover:text-primary transition-colors">{{ chapter.title }}</span>
            </NuxtLink>
            <div
              class="flex items-center gap-2 sm:gap-3 shrink-0"
              @click.stop
            >
              <ReaderOfflineBadge
                v-if="loggedIn"
                :manga-id="mangaData?.id ?? mangaId"
                :chapter-id="chapter.id"
              />
              <span class="hidden sm:inline font-mono text-xs text-muted">{{ chapter.pagesCount }} pg</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="xs"
              >
                {{ chapter.language.toUpperCase() }}
              </UBadge>
              <ReaderDownloadButton
                v-if="loggedIn"
                :manga-id="mangaData?.id ?? mangaId"
                :chapter-id="chapter.id"
                show-label
              />
            </div>
          </div>
        </div>
      </div>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaFull, ChapterSummary } from '@skald-scan/shared'
import { Language } from '@skald-scan/shared'
import type { ChapterCacheMeta } from '~/composables/useOfflineCache'
import { mangaCoverUrl } from '~/utils/mangaCover'

const route = useRoute()
const mangaId = route.params.id as string

const { loggedIn } = useAuthSession()
const { isOnline, listCachedChapters } = useOfflineCache()
const { fetchSavedStatus, setSaved } = useMyLibrary()
const savedInLibrary = ref(false)
const savingLibrary = ref(false)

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
})

watch(loggedIn, () => {
  refreshSavedStatus()
})

const { language: readerLanguage, init: initLanguage, setLanguage } = useReaderLanguage()
await initLanguage()

const routeLang = computed(() => {
  const v = route.query.lang
  return typeof v === 'string' ? v : null
})

const selectedLanguage = computed<string>(() => routeLang.value ?? readerLanguage.value ?? Language.En)

const { data: response, pending, error, refresh } = await useFetch<{ manga: MangaFull, chapters: ChapterSummary[] }>(
  () => `/api/proxy/manga/${mangaId}`,
  { query: { lang: selectedLanguage }, server: false }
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

const filteredChapters = computed(() => {
  if (offlineMode.value) {
    return offlineChapters.value.map(meta => ({
      id: meta.chapterId,
      chapterNumber: meta.chapterNumber ?? 0,
      title: meta.chapterTitle ?? 'Chapter',
      pagesCount: meta.pagesCount ?? 0,
      language: meta.language ?? Language.En
    }))
  }

  const list = [...chapters.value].sort((a, b) => a.chapterNumber - b.chapterNumber)
  const inLang = list.filter(c => c.language === selectedLanguage.value)
  return inLang.length > 0 ? inLang : list
})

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
    ? absoluteMangaCoverUrl(mangaData.value.id, mangaData.value.coverUrl)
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

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

function parseTags(tags: string | null): string[] {
  if (!tags) return []
  try {
    return JSON.parse(tags)
  } catch {
    return []
  }
}
</script>
