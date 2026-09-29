<template>
  <UContainer class="py-0 md:py-10 space-y-4 md:space-y-8 max-lg:px-0">
    <UEmpty
      v-if="showGuestCta"
      icon="i-lucide-user"
      title="Your profile"
      description="Sign in to see reading stats, Library, history, and offline downloads."
      class="px-4 py-8"
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' },
        { label: 'Create Account', icon: 'i-lucide-user-plus', color: 'neutral', variant: 'outline', to: '/auth/sign-up' },
        { label: 'Settings', icon: 'i-lucide-settings', color: 'neutral', variant: 'ghost', onClick: openSiteSettings }
      ]"
    />

    <div
      v-else-if="!ready && isMember"
      class="space-y-6 px-4 md:px-0"
    >
      <USkeleton class="h-36 w-full rounded-sm" />
      <USkeleton class="h-64 w-full rounded-sm" />
    </div>

    <template v-else>
      <section class="relative overflow-hidden border border-default clip-cut bg-elevated max-lg:border-x-0 max-lg:[clip-path:none]">
        <div class="relative h-24 md:h-36 bg-gradient-to-r from-primary/25 via-elevated to-elevated dot-grid border-b border-default">
          <div
            class="absolute inset-0 flex items-center justify-center font-display text-5xl md:text-7xl text-primary/15 select-none"
            aria-hidden="true"
          >
            ᛟ
          </div>
        </div>

        <div class="px-4 sm:px-6 lg:px-8 pb-5 md:pb-7 -mt-10 md:-mt-14">
          <div class="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-6">
            <UAvatar
              :alt="displayName"
              color="primary"
              size="3xl"
              :ui="{
                root: 'size-20 md:size-24 ring-4 ring-elevated clip-cut-sm rounded-sm shrink-0 text-2xl md:text-3xl'
              }"
            />

            <div class="min-w-0 flex-1 space-y-1 sm:pb-1">
              <h1 class="font-display text-2xl md:text-3xl font-bold tracking-tight text-highlighted truncate">
                {{ displayName }}
              </h1>
              <p class="font-mono text-xs md:text-sm text-muted">
                <span>@{{ handle }}</span>
                <span
                  v-if="user?.role"
                  class="text-toned"
                > · {{ user.role }}</span>
              </p>
            </div>

            <div class="flex flex-wrap gap-2 sm:pb-1">
              <UButton
                to="/library"
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-lucide-star"
                class="hidden sm:inline-flex font-mono uppercase tracking-wider text-xs"
              >
                Library
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-lucide-settings"
                class="font-mono uppercase tracking-wider text-xs"
                @click="openSiteSettings"
              >
                Settings
              </UButton>
              <UButton
                to="/propose"
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-lucide-plus"
                class="font-mono uppercase tracking-wider text-xs"
              >
                Propose
              </UButton>
              <UButton
                to="/reports"
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-lucide-flag"
                class="font-mono uppercase tracking-wider text-xs"
              >
                Reports
              </UButton>
            </div>
          </div>

          <div class="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mt-5 md:mt-6">
            <div
              v-for="stat in stats"
              :key="stat.label"
              class="flex flex-col items-center justify-center gap-0.5 px-2 py-3 md:py-4 bg-muted/80 border border-default rounded-sm"
            >
              <div
                class="font-display text-xl md:text-2xl font-bold tabular-nums"
                :class="stat.valueClass"
              >
                {{ stat.value }}
              </div>
              <div class="font-mono text-[9px] md:text-[10px] text-toned uppercase tracking-[0.14em]">
                {{ stat.label }}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="border border-default clip-cut bg-elevated px-4 sm:px-6 lg:px-8 py-4 md:py-5 max-lg:border-x-0 max-lg:[clip-path:none]">
        <UTabs
          v-model="activeTab"
          :items="tabItems"
          variant="link"
          color="primary"
          class="w-full"
          :ui="{
            list: 'border-b border-default w-full',
            trigger: 'grow font-mono text-xs uppercase tracking-wider min-h-11 px-2'
          }"
        >
          <template #library>
            <div class="pt-5 space-y-4">
              <div
                v-if="libraryPending"
                class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4"
              >
                <USkeleton
                  v-for="i in 6"
                  :key="i"
                  class="aspect-[2/3] clip-cut-sm"
                />
              </div>
              <UEmpty
                v-else-if="libraryList.length === 0"
                icon="i-lucide-star"
                title="No Library titles yet"
                description="Star titles from the catalog to collect them here."
                :actions="[{ label: 'Browse', icon: 'i-lucide-compass', to: '/browse' }]"
              />
              <template v-else>
                <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4">
                  <ReaderMangaCard
                    v-for="manga in libraryList"
                    :key="manga.id"
                    :manga="manga"
                  />
                </div>
                <UButton
                  to="/library"
                  variant="link"
                  color="primary"
                  size="sm"
                  trailing-icon="i-lucide-arrow-right"
                  class="font-mono uppercase tracking-wider px-0"
                >
                  Open Library
                </UButton>
              </template>
            </div>
          </template>

          <template #history>
            <div class="pt-5 space-y-4">
              <div
                v-if="historyPending"
                class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4"
              >
                <USkeleton
                  v-for="i in 6"
                  :key="i"
                  class="h-28 clip-cut-sm"
                />
              </div>
              <UEmpty
                v-else-if="historyList.length === 0"
                icon="i-lucide-bookmark"
                title="No reading history"
                description="Progress appears here once you start reading while signed in."
                :actions="[{ label: 'Browse', icon: 'i-lucide-compass', to: '/browse' }]"
              />
              <template v-else>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
                  <ReaderContinueCard
                    v-for="item in historyList"
                    :key="item.mangaId"
                    :manga-id="item.mangaId"
                    :title="item.title"
                    :cover-url="item.coverUrl"
                    :chapter-id="item.chapterId"
                    :chapter-number="item.chapterNumber"
                    :last-page-read="item.lastPageRead"
                  />
                </div>
                <UButton
                  to="/shelf"
                  variant="link"
                  color="primary"
                  size="sm"
                  trailing-icon="i-lucide-arrow-right"
                  class="font-mono uppercase tracking-wider px-0"
                >
                  Open continue
                </UButton>
              </template>
            </div>
          </template>

          <template #downloads>
            <div class="pt-5 space-y-4">
              <div
                v-if="downloadsPending"
                class="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <USkeleton
                  v-for="i in 4"
                  :key="i"
                  class="h-20 clip-cut-sm"
                />
              </div>
              <UEmpty
                v-else-if="downloadGroups.length === 0"
                icon="i-lucide-download"
                title="Nothing saved offline"
                description="Open a title, tap Download, and choose chapters to save on this device."
                :actions="[{ label: 'Browse', icon: 'i-lucide-compass', to: '/browse' }]"
              />
              <template v-else>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <NuxtLink
                    v-for="group in downloadGroups"
                    :key="group.mangaId"
                    :to="`/manga/${group.mangaId}`"
                    class="flex items-center gap-3 p-3 border border-default rounded-sm hover:border-primary transition-colors duration-200 active:scale-[0.99]"
                  >
                    <div class="size-14 md:size-16 shrink-0 clip-cut-sm overflow-hidden bg-muted relative">
                      <img
                        v-if="downloadCover(group)"
                        :src="downloadCover(group)!"
                        :alt="group.mangaTitle"
                        class="w-full h-full object-cover"
                        loading="lazy"
                      >
                      <span class="absolute top-1 right-1 size-4 rounded-full bg-success flex items-center justify-center">
                        <UIcon
                          name="i-lucide-check"
                          class="size-2.5 text-inverted"
                        />
                      </span>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="text-sm md:text-base text-highlighted font-medium truncate">
                        {{ group.mangaTitle }}
                      </p>
                      <p class="font-mono text-[10px] md:text-xs text-muted uppercase tracking-wider mt-0.5">
                        {{ group.chapters.length }} ch · {{ formatCacheSize(group.totalSize) }}
                      </p>
                    </div>
                  </NuxtLink>
                </div>
                <UButton
                  to="/downloads"
                  variant="link"
                  color="primary"
                  size="sm"
                  trailing-icon="i-lucide-arrow-right"
                  class="font-mono uppercase tracking-wider px-0"
                >
                  Manage downloads
                </UButton>
              </template>
            </div>
          </template>
        </UTabs>
      </section>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import type { MyLibraryResponse } from '@skald-scan/shared'
import type { TabsItem } from '@nuxt/ui'
import {
  formatCacheSize,
  type CachedMangaGroup
} from '~/utils/offline-cache-db'
import { mangaCoverUrl } from '~/utils/mangaCover'

definePageMeta({ memberAccess: 'requireMember' })

useSeoMeta({
  title: 'Profile',
  description: 'Your Skald Scan profile, stats, and reading collections.',
  ogTitle: 'Profile | Skald Scan',
  robots: 'noindex, nofollow'
})

type ProgressItem = {
  mangaId: string
  title: string
  coverUrl: string | null
  chapterId: string
  chapterNumber: number
  lastPageRead: number
  lastReadAt: number
}

const { loggedIn, user, ready } = useUserSession()
const { isMember } = useMemberAccess()
const showGuestCta = computed(() => !loggedIn.value && (ready.value || !isMember.value))
const catalog = useMemberCatalog()
const { language, init } = useReaderLanguage()
const { listCachedMangaGroups, getCacheSize } = useOfflineCache()
const siteSettingsOpen = useState('site-settings-open', () => false)
await init()

const activeTab = ref('library')
const libraryList = ref<MyLibraryResponse['manga']>([])
const historyList = ref<ProgressItem[]>([])
const downloadGroups = ref<CachedMangaGroup[]>([])
const cacheBytes = ref(0)
const libraryPending = ref(false)
const historyPending = ref(false)
const downloadsPending = ref(false)

const displayName = computed(() =>
  user.value?.name || user.value?.email?.split('@')[0] || 'Reader'
)

const handle = computed(() => {
  const raw = user.value?.name || user.value?.email?.split('@')[0] || 'reader'
  return raw.toLowerCase().replace(/\s+/g, '')
})

const streakDays = computed(() => {
  const days = new Set(
    historyList.value.map(item =>
      new Date(item.lastReadAt).toISOString().slice(0, 10)
    )
  )
  if (days.size === 0) return 0

  const cursor = new Date()
  const today = cursor.toISOString().slice(0, 10)
  if (!days.has(today)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1)
    if (!days.has(cursor.toISOString().slice(0, 10))) return 0
  }

  let streak = 0
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  return streak
})

const stats = computed(() => [
  {
    label: 'Read',
    value: String(historyList.value.length),
    valueClass: 'text-primary'
  },
  {
    label: 'Library',
    value: String(libraryList.value.length),
    valueClass: 'text-highlighted'
  },
  {
    label: 'Saved',
    value: cacheBytes.value > 0 ? formatCacheSize(cacheBytes.value) : '0',
    valueClass: 'text-success'
  },
  {
    label: 'Streak',
    value: streakDays.value > 0 ? `${streakDays.value}d` : '-',
    valueClass: 'text-highlighted'
  }
])

const tabItems = computed<TabsItem[]>(() => [
  { label: 'Library', value: 'library', slot: 'library' },
  { label: 'History', value: 'history', slot: 'history' },
  { label: 'Downloads', value: 'downloads', slot: 'downloads' }
])

function downloadCover(group: CachedMangaGroup): string | null {
  return mangaCoverUrl(group.mangaId, group.mangaCoverUrl)
}

function openSiteSettings() {
  siteSettingsOpen.value = true
}

async function loadLibrary() {
  if (!loggedIn.value) return
  libraryPending.value = true
  try {
    const data = await catalog.listLibrary({ lang: language.value }) as MyLibraryResponse
    libraryList.value = data.manga
  } catch {
    libraryList.value = []
  } finally {
    libraryPending.value = false
  }
}

async function loadHistory() {
  if (!loggedIn.value) return
  historyPending.value = true
  try {
    const data = await catalog.listProgress<{ items: ProgressItem[] }>()
    historyList.value = data.items
  } catch {
    historyList.value = []
  } finally {
    historyPending.value = false
  }
}

async function loadDownloads() {
  if (!loggedIn.value) return
  downloadsPending.value = true
  try {
    downloadGroups.value = await listCachedMangaGroups()
    cacheBytes.value = await getCacheSize()
  } catch {
    downloadGroups.value = []
    cacheBytes.value = 0
  } finally {
    downloadsPending.value = false
  }
}

async function loadAll() {
  await Promise.all([loadLibrary(), loadHistory(), loadDownloads()])
}

watch(loggedIn, (ok) => {
  if (ok) loadAll()
}, { immediate: true })
</script>
