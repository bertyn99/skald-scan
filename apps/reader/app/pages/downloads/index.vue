<template>
  <UContainer class="py-4 md:py-8 space-y-6 md:space-y-8">
    <ReaderPageHeader
      overline="Offline"
      title="Downloads"
      description="Chapters saved on this device for offline reading"
    />

    <UEmpty
      v-if="showGuestCta"
      icon="i-lucide-download"
      title="Save chapters offline"
      description="Sign in to download chapters for offline reading on this device."
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' },
        { label: 'Create Account', icon: 'i-lucide-user-plus', color: 'neutral', variant: 'outline', to: '/auth/sign-up' }
      ]"
    />

    <div
      v-else-if="!ready || pending"
      class="space-y-6"
    >
      <USkeleton class="h-8 w-48" />
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <USkeleton
          v-for="i in 4"
          :key="i"
          class="h-32 rounded-sm"
        />
      </div>
    </div>

    <UEmpty
      v-else-if="groups.length === 0"
      icon="i-lucide-hard-drive"
      title="No downloads yet"
      description="Open a title, tap Download, and choose the chapters to save on this device."
      :actions="[{ label: 'Browse catalog', icon: 'i-lucide-compass', to: '/browse' }]"
    />

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="font-mono text-xs uppercase tracking-wide text-muted">
          {{ totalChapters }} chapter{{ totalChapters === 1 ? '' : 's' }} · {{ formatCacheSize(totalSize) }}
        </p>
        <ReaderRavenButton
          color="error"
          variant="outline"
          size="sm"
          icon="i-lucide-trash-2"
          :loading="clearing"
          @click="confirmClear"
        >
          Clear all
        </ReaderRavenButton>
      </div>

      <div class="space-y-8">
        <section
          v-for="group in groups"
          :key="group.mangaId"
          class="space-y-4"
        >
          <div class="flex items-center gap-4">
            <div class="relative w-14 h-20 shrink-0 overflow-hidden bg-hud clip-cut-sm">
              <img
                v-if="coverUrl(group)"
                :src="coverUrl(group)!"
                :alt="group.mangaTitle"
                class="absolute inset-0 w-full h-full object-cover"
              >
              <div
                v-else
                class="absolute inset-0 flex items-center justify-center text-muted"
              >
                <UIcon
                  name="i-lucide-image"
                  class="size-5"
                />
              </div>
            </div>
            <div class="min-w-0">
              <h2 class="font-display text-lg font-semibold text-highlighted truncate">
                {{ group.mangaTitle }}
              </h2>
              <p class="font-mono text-xs text-muted">
                {{ group.chapters.length }} chapter{{ group.chapters.length === 1 ? '' : 's' }} · {{ formatCacheSize(group.totalSize) }}
              </p>
            </div>
          </div>

          <div class="divide-y divide-default ring ring-default bg-elevated/40 clip-cut-sm overflow-hidden">
            <div
              v-for="chapter in group.chapters"
              :key="chapter.chapterId"
              class="flex items-center justify-between gap-3 px-4 py-3"
            >
              <NuxtLink
                :to="`/read/${group.mangaId}/${chapter.chapterId}`"
                class="flex flex-1 items-center gap-3 min-w-0 group"
              >
                <span class="font-mono text-sm text-muted w-10 shrink-0">
                  {{ chapter.chapterNumber ?? '—' }}
                </span>
                <span class="text-sm font-medium truncate group-hover:text-primary transition-colors">
                  {{ chapter.chapterTitle ?? 'Chapter' }}
                </span>
              </NuxtLink>
              <div class="flex items-center gap-2 shrink-0">
                <span class="hidden sm:inline font-mono text-xs text-muted">
                  {{ formatCacheSize(chapter.size) }}
                </span>
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-trash-2"
                  :loading="removingId === chapter.chapterId"
                  aria-label="Remove download"
                  @click="removeDownload(group.mangaId, chapter.chapterId)"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </template>
  </UContainer>
</template>

<script setup lang="ts">
import type { CachedMangaGroup } from '~/utils/offline-cache-db'
import { formatCacheSize } from '~/utils/offline-cache-db'
import { mangaCoverUrl } from '~/utils/mangaCover'

definePageMeta({ memberAccess: 'requireMember' })

useSeoMeta({
  title: 'Downloads',
  description: 'Offline chapters saved on this device.',
  ogTitle: 'Downloads | Skald Scan',
  robots: 'noindex, nofollow'
})

const { loggedIn, ready } = useUserSession()
const { isMember } = useMemberAccess()
const showGuestCta = computed(() => !loggedIn.value && (ready.value || !isMember.value))
const { listCachedMangaGroups, removeChapter, clearCache, getCacheSize } = useOfflineCache()

const groups = ref<CachedMangaGroup[]>([])
const pending = ref(false)
const clearing = ref(false)
const removingId = ref<string | null>(null)
const totalSize = ref(0)

const totalChapters = computed(() =>
  groups.value.reduce((sum: number, group: CachedMangaGroup) => sum + group.chapters.length, 0)
)

function coverUrl(group: CachedMangaGroup): string | null {
  return mangaCoverUrl(group.mangaId, group.mangaCoverUrl)
}

async function loadDownloads() {
  if (!loggedIn.value) {
    groups.value = []
    totalSize.value = 0
    return
  }

  pending.value = true
  try {
    groups.value = await listCachedMangaGroups()
    totalSize.value = await getCacheSize()
  } finally {
    pending.value = false
  }
}

async function removeDownload(mangaId: string, chapterId: string) {
  removingId.value = chapterId
  try {
    await removeChapter(mangaId, chapterId)
    await loadDownloads()
  } finally {
    removingId.value = null
  }
}

async function confirmClear() {
  if (!confirm('Remove all downloaded chapters from this device?')) return
  clearing.value = true
  try {
    await clearCache()
    await loadDownloads()
  } finally {
    clearing.value = false
  }
}

onMounted(() => loadDownloads())
watch(loggedIn, () => loadDownloads())
</script>
