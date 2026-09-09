<template>
  <UContainer class="py-4 md:py-8 space-y-6 md:space-y-8">
    <ReaderPageHeader
      overline="Resume"
      title="Continue Reading"
      description="Pick up where you left off across devices"
    />

    <UEmpty
      v-if="showGuestCta"
      icon="i-lucide-bookmark"
      title="Track your reading"
      description="Sign in to sync progress across devices. Guests can browse and read freely - progress just is not saved."
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' },
        { label: 'Create Account', icon: 'i-lucide-user-plus', color: 'neutral', variant: 'outline', to: '/auth/sign-up' }
      ]"
    />

    <div
      v-else-if="!ready || pending"
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
    >
      <USkeleton
        v-for="i in 6"
        :key="i"
        class="h-28 clip-cut-sm"
      />
    </div>

    <UEmpty
      v-else-if="error"
      icon="i-lucide-alert-circle"
      title="Failed to load reading history"
      description="Could not fetch your reading history."
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', onClick: loadShelf }]"
    />

    <UEmpty
      v-else-if="mangaList.length === 0"
      icon="i-lucide-bookmark"
      title="No reading history yet"
      description="Start reading to see your progress here."
      :actions="[{ label: 'Browse catalog', icon: 'i-lucide-compass', to: '/browse' }]"
    />

    <div
      v-else
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
    >
      <ReaderContinueCard
        v-for="item in mangaList"
        :key="item.mangaId"
        :manga-id="item.mangaId"
        :title="item.title"
        :cover-url="item.coverUrl"
        :chapter-id="item.chapterId"
        :chapter-number="item.chapterNumber"
        :last-page-read="item.lastPageRead"
        :chapter-count="chapterCounts[item.mangaId]"
      />
    </div>
  </UContainer>
</template>

<script setup lang="ts">
import { dashboardApi } from '~/utils/dashboardApi'

definePageMeta({ memberAccess: 'requireMember' })

useSeoMeta({
  title: 'Continue Reading',
  description: 'Pick up where you left off on Skald Scan.',
  ogTitle: 'Continue Reading | Skald Scan',
  robots: 'noindex, nofollow'
})

type ProgressItem = {
  mangaId: string
  title: string
  coverUrl: string | null
  status: string
  chapterId: string
  chapterNumber: number
  lastPageRead: number
  lastReadAt: number
}

const { loggedIn, ready } = useUserSession()
const { isMember } = useMemberAccess()
const showGuestCta = computed(() => !loggedIn.value && (ready.value || !isMember.value))
const catalog = useMemberCatalog()

const mangaList = ref<ProgressItem[]>([])
const chapterCounts = ref<Record<string, number>>({})
const pending = ref(false)
const error = ref(false)

async function loadShelf() {
  if (!loggedIn.value) return
  pending.value = true
  error.value = false
  try {
    const data = await catalog.listProgress<{ items: ProgressItem[] }>()
    mangaList.value = data.items

    const counts: Record<string, number> = {}
    await Promise.all(data.items.map(async (item) => {
      try {
        const detail = await $fetch<{ manga: { chapterCount: number } }>(
          dashboardApi(`/manga/${item.mangaId}`)
        )
        counts[item.mangaId] = detail.manga.chapterCount
      } catch {
        counts[item.mangaId] = 0
      }
    }))
    chapterCounts.value = counts
  } catch {
    error.value = true
  } finally {
    pending.value = false
  }
}

onMounted(() => loadShelf())
</script>
