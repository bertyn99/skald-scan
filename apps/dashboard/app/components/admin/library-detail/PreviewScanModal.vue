<template>
  <UModal
    v-model:open="open"
    title="Preview scan"
    :ui="{ content: 'sm:max-w-3xl' }"
  >
    <template #body>
      <div
        v-if="previewableChapters.length === 0"
        class="py-12 text-center text-muted"
      >
        <UIcon
          name="i-lucide-image-off"
          class="size-8 mx-auto mb-2 opacity-50"
        />
        <p>No downloaded chapters available to preview.</p>
      </div>
      <div
        v-else
        class="space-y-4"
      >
        <div class="flex items-center gap-3 flex-wrap">
          <span class="text-sm text-muted shrink-0">Chapter</span>
          <USelect
            v-model="selectedChapterId"
            :items="chapterOptions"
            class="min-w-48 flex-1"
          />
          <span class="text-sm text-muted shrink-0 tabular-nums ml-auto">
            Page {{ currentPage }} / {{ totalPages }}
          </span>
        </div>
        <UCarousel
          :items="pageUrls"
          :arrows="pageUrls.length > 1"
          :dots="pageUrls.length > 1"
          :loop="pageUrls.length > 1"
          :ui="{ item: 'min-w-0 shrink-0 basis-full flex items-center justify-center h-[65vh]' }"
          class="rounded-lg overflow-hidden bg-muted/30"
          @select="onSelect"
        >
          <template #default="{ item }">
            <div
              v-if="failedPages.includes(item)"
              class="flex flex-col items-center justify-center gap-2 text-muted"
            >
              <UIcon
                name="i-lucide-image-off"
                class="size-8 opacity-50"
              />
              <span class="text-sm">Failed to load this page.</span>
            </div>
            <img
              v-else
              :src="item"
              alt="Manga page"
              class="max-h-full max-w-full object-contain"
              loading="lazy"
              @error="failedPages = [...failedPages, item]"
            >
          </template>
        </UCarousel>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import type { ChapterSummary } from '@skald-scan/shared'
import { ChapterStatus, pageUrl } from '@skald-scan/shared'

const open = defineModel<boolean>('open', { required: true })

const props = defineProps<{
  mangaId: string
  chapters: ChapterSummary[]
}>()

const previewableChapters = computed(() =>
  props.chapters.filter(c => c.status === ChapterStatus.Available && c.pagesCount > 0)
)

const chapterOptions = computed(() =>
  previewableChapters.value.map(c => ({
    label: `Ch. ${c.chapterNumber}${c.title ? ` — ${c.title}` : ''} (${c.language})`,
    value: c.id
  }))
)

const selectedChapterId = ref<string | undefined>(undefined)

watch(previewableChapters, (list) => {
  if (list.length && !selectedChapterId.value) {
    selectedChapterId.value = list[0]!.id
  }
  if (selectedChapterId.value && !list.find(c => c.id === selectedChapterId.value)) {
    selectedChapterId.value = list[0]?.id ?? undefined
  }
}, { immediate: true })

const selectedChapter = computed(() =>
  previewableChapters.value.find(c => c.id === selectedChapterId.value) ?? null
)

const totalPages = computed(() => selectedChapter.value?.pagesCount ?? 0)

const pageUrls = computed(() => {
  if (!selectedChapter.value) return []
  const ch = selectedChapter.value
  return Array.from({ length: ch.pagesCount }, (_, i) =>
    pageUrl({
      mangaId: props.mangaId,
      chapterId: ch.id,
      page: i + 1,
      via: 'dashboard',
      w: 800
    })
  )
})

const currentPage = ref(1)
const failedPages = ref<string[]>([])

watch(open, (isOpen) => {
  if (isOpen) {
    currentPage.value = 1
    failedPages.value = []
  }
})

watch(selectedChapterId, () => {
  currentPage.value = 1
  failedPages.value = []
})

function onSelect(selectedIndex: number) {
  currentPage.value = selectedIndex + 1
}
</script>
