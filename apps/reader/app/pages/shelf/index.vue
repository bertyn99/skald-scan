<template>
  <UContainer class="py-8 space-y-8">
    <ReaderPageHeader
      title="Continue Reading"
      description="Pick up where you left off across devices"
    />

    <UEmpty
      v-if="!loggedIn"
      icon="i-lucide-bookmark"
      title="Track your reading"
      description="Sign in to sync progress across devices. Guests can browse and read freely - progress just is not saved."
      :actions="[
        { label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' },
        { label: 'Create Account', icon: 'i-lucide-user-plus', color: 'neutral', variant: 'outline', to: '/auth/sign-up' }
      ]"
    />

    <div
      v-else-if="pending"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <USkeleton
        v-for="i in 6"
        :key="i"
        class="aspect-[2/3] rounded-sm"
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
      class="space-y-8"
    >
      <ReaderContinueCard
        v-if="continueItem"
        :manga-id="continueItem.mangaId"
        :title="continueItem.title"
        :cover-url="continueItem.coverUrl"
        :chapter-id="continueItem.chapterId"
        :chapter-number="continueItem.chapterNumber"
        :last-page-read="continueItem.lastPageRead"
      />
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
        <ReaderMangaCard
          v-for="item in mangaList"
          :key="item.mangaId"
          :manga="toCard(item)"
          :to="`/read/${item.mangaId}/${item.chapterId}`"
        />
      </div>
    </div>
  </UContainer>
</template>

<script setup lang="ts">
import type { MangaListItem } from '@skald-scan/shared'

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

const { loggedIn } = useAuthSession()
const { authedFetch } = useAuthedFetch()

const mangaList = ref<ProgressItem[]>([])
const pending = ref(false)
const error = ref(false)
const continueItem = computed(() => mangaList.value[0] ?? null)

async function loadShelf() {
  if (!loggedIn.value) return
  pending.value = true
  error.value = false
  try {
    const data = await authedFetch<{ items: ProgressItem[] }>(dashboardApi('/reading-progress'))
    mangaList.value = data.items
  } catch {
    error.value = true
  } finally {
    pending.value = false
  }
}

onMounted(() => loadShelf())

function toCard(item: ProgressItem): MangaListItem {
  return {
    id: item.mangaId,
    title: item.title,
    coverUrl: item.coverUrl,
    status: item.status as MangaListItem['status'],
    chapterCount: 0,
    updatedAt: item.lastReadAt,
    lastReadChapter: item.chapterNumber
  }
}
</script>
