<template>
  <UContainer class="py-8 space-y-6">
    <div class="flex items-center gap-3">
      <div class="w-1 h-6 bg-primary clip-cut-sm" />
      <h1 class="text-2xl font-bold font-display">
        Continue Reading
      </h1>
    </div>

    <!-- Guest: sign-in CTA -->
    <div
      v-if="!loggedIn"
      class="text-center py-16 space-y-4"
    >
      <UIcon
        name="i-lucide-bookmark"
        class="w-12 h-12 mx-auto text-primary"
      />
      <h2 class="text-xl font-bold font-display">
        Track Your Reading
      </h2>
      <p class="text-muted max-w-md mx-auto">
        Sign in to sync your reading progress across devices and pick up where you left off.
        Guests can browse and read freely — progress just isn't saved.
      </p>
      <div class="flex gap-3 justify-center">
        <UButton
          to="/auth/sign-in"
          icon="i-lucide-log-in"
        >
          Sign In
        </UButton>
        <UButton
          to="/auth/sign-up"
          variant="outline"
          icon="i-lucide-user-plus"
        >
          Create Account
        </UButton>
      </div>
    </div>

    <!-- Loading (authenticated users only) -->
    <div
      v-else-if="pending"
      class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6"
    >
      <USkeleton
        v-for="i in 6"
        :key="i"
        class="aspect-[3/4] rounded-sm"
      />
    </div>

    <!-- Error -->
    <div
      v-else-if="error"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-alert-circle"
        class="w-12 h-12 mx-auto mb-4 text-error"
      />
      <p>Failed to load shelf.</p>
      <UButton
        variant="outline"
        class="mt-4"
        @click="loadShelf"
      >
        Retry
      </UButton>
    </div>

    <!-- Empty -->
    <div
      v-else-if="mangaList.length === 0"
      class="text-center py-16 text-muted"
    >
      <UIcon
        name="i-lucide-bookmark"
        class="w-12 h-12 mx-auto mb-4"
      />
      <p>No reading history yet. Start reading to build your shelf.</p>
      <UButton
        to="/library"
        class="mt-4"
        icon="i-lucide-library"
      >
        Browse Library
      </UButton>
    </div>

    <!-- Shelf with continue card -->
    <div
      v-else
      class="space-y-6"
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

useHead({ title: 'Shelf — Skald Scan' })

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
