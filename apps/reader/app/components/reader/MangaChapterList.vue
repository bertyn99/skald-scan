<script setup lang="ts">
import type { ChapterSummary } from '@skald-scan/shared'

const props = defineProps<{
  mangaId: string
  chapters: ChapterSummary[]
  selectedLanguage: string
  languageOptions: Array<{ label: string, value: string }>
  offlineMode: boolean
  languageFallback: boolean
  loggedIn: boolean
  readChapterIds: Set<string>
  readCount: number
}>()

const emit = defineEmits<{
  languageChange: [value: string]
}>()

const sortDesc = ref(true)
const showDownloadPicker = ref(false)

const sortedChapters = computed(() => {
  const list = [...props.chapters]
  list.sort((a, b) =>
    sortDesc.value
      ? b.chapterNumber - a.chapterNumber
      : a.chapterNumber - b.chapterNumber
  )
  return list
})

const totalChapters = computed(() => props.chapters.length)

const readPercent = computed(() => {
  if (totalChapters.value <= 0) return 0
  return Math.min(100, Math.round((props.readCount / totalChapters.value) * 100))
})
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <div class="flex items-center gap-3">
        <div
          class="section-accent"
          aria-hidden="true"
        />
        <h2 class="font-display text-xl font-semibold text-highlighted uppercase tracking-wider">
          Chapters
        </h2>
        <span class="font-mono text-xs text-muted">{{ totalChapters }}</span>
      </div>

      <div class="flex items-center gap-2">
        <span class="font-mono text-[10px] uppercase tracking-widest text-muted">Language</span>
        <USelect
          :model-value="selectedLanguage"
          :items="languageOptions"
          size="xs"
          class="w-28"
          @update:model-value="emit('languageChange', $event)"
        />
        <ReaderRavenButton
          variant="outline"
          color="neutral"
          size="xs"
          :icon="sortDesc ? 'i-lucide-arrow-down-wide-narrow' : 'i-lucide-arrow-up-wide-narrow'"
          @click="sortDesc = !sortDesc"
        >
          {{ sortDesc ? 'Desc' : 'Asc' }}
        </ReaderRavenButton>
        <ReaderDownloadButton
          v-if="!offlineMode && totalChapters > 0"
          show-label
          @pick="showDownloadPicker = true"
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

    <div
      v-if="loggedIn && totalChapters > 0"
      class="flex items-center gap-4 px-3 py-2 bg-muted border border-default rounded-sm"
    >
      <span class="font-mono text-[10px] text-toned uppercase tracking-wider shrink-0">Read progress</span>
      <ReaderProgressBar
        :percent="readPercent"
        size="sm"
        class="flex-1"
      />
      <span class="font-mono text-[10px] text-primary font-medium shrink-0">
        {{ readCount }}/{{ totalChapters }}
      </span>
    </div>

    <UEmpty
      v-if="chapters.length === 0"
      icon="i-lucide-list"
      title="No chapters"
      :description="`No chapters available in ${selectedLanguage.toUpperCase()} yet.`"
      size="md"
    />

    <div
      v-else
      class="divide-y divide-default ring ring-default bg-elevated/40 clip-cut-sm overflow-hidden max-h-[28rem] overflow-y-auto"
    >
      <div
        v-for="chapter in sortedChapters"
        :key="chapter.id"
        class="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/60 transition-colors border-l-2 border-transparent hover:border-primary"
        :class="readChapterIds.has(chapter.id) ? 'border-l-primary/40' : ''"
      >
        <NuxtLink
          :to="`/read/${mangaId}/${chapter.id}`"
          class="flex flex-1 items-center gap-3 min-w-0 group"
        >
          <UIcon
            v-if="readChapterIds.has(chapter.id)"
            name="i-lucide-check"
            class="size-4 text-primary shrink-0"
          />
          <span
            v-else
            class="w-4 shrink-0"
          />
          <span class="font-mono text-sm text-muted w-10 shrink-0">{{ chapter.chapterNumber }}</span>
          <span class="text-sm font-medium truncate group-hover:text-primary transition-colors">{{ chapter.title }}</span>
        </NuxtLink>
        <div
          class="flex items-center gap-2 sm:gap-3 shrink-0"
          @click.stop
        >
          <ReaderOfflineBadge
            v-if="loggedIn"
            :manga-id="mangaId"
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
        </div>
      </div>
    </div>

    <LazyReaderDownloadPickerSheet
      v-if="showDownloadPicker"
      :open="true"
      :manga-id="mangaId"
      :chapters="chapters"
      @close="showDownloadPicker = false"
    />
  </div>
</template>
