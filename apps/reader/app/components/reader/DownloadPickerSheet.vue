<script setup lang="ts">
import type { ChapterSummary } from '@skald-scan/shared'
import type { CacheChaptersProgress } from '~/composables/useOfflineCache'
import {
  chapterIdsFromCurrent,
  pendingDownloadIds,
  undownloadedChapterIds
} from '~/utils/download-selection'

const props = withDefaults(defineProps<{
  open: boolean
  mangaId: string
  chapters: ChapterSummary[]
  currentChapterId?: string
  onDark?: boolean
}>(), {
  currentChapterId: undefined,
  onDark: false
})

const emit = defineEmits<{
  close: []
}>()

const route = useRoute()
const { loggedIn } = useUserSession()
const { cacheChapters, isCached, cachedChapterIds, refreshCachedChapters } = useOfflineCache()
const toast = useToast()

const sortDesc = ref(false)
const selectedIds = ref<string[]>([])
const saving = ref(false)
const progress = ref<CacheChaptersProgress | null>(null)
const closeButton = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
let abortController: AbortController | null = null

const sortedChapters = computed(() => {
  const list = [...props.chapters.filter(chapter => chapter.pagesCount > 0)]
  list.sort((a, b) =>
    sortDesc.value
      ? b.chapterNumber - a.chapterNumber
      : a.chapterNumber - b.chapterNumber
  )
  return list
})

const orderedIds = computed(() =>
  [...props.chapters]
    .filter(chapter => chapter.pagesCount > 0)
    .sort((a, b) => a.chapterNumber - b.chapterNumber)
    .map(chapter => chapter.id)
)

const pendingIds = computed(() =>
  pendingDownloadIds(selectedIds.value, cachedChapterIds.value)
)

const selectedCount = computed(() => pendingIds.value.length)

const signInUrl = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

const shellClass = computed(() =>
  props.onDark
    ? 'bg-black/95 border-white/10 text-white'
    : 'bg-elevated border-default text-default'
)

function isSelected(chapterId: string): boolean {
  return selectedIds.value.includes(chapterId)
}

function toggleChapter(chapterId: string, next: boolean | 'indeterminate') {
  if (isCached(props.mangaId, chapterId) || saving.value) return
  const checked = next === true
  if (checked) {
    if (!isSelected(chapterId)) selectedIds.value = [...selectedIds.value, chapterId]
    return
  }
  selectedIds.value = selectedIds.value.filter(id => id !== chapterId)
}

function selectUndownloaded() {
  selectedIds.value = undownloadedChapterIds(orderedIds.value, cachedChapterIds.value)
}

function selectFromCurrent() {
  const fromHere = chapterIdsFromCurrent(orderedIds.value, props.currentChapterId)
  selectedIds.value = undownloadedChapterIds(fromHere, cachedChapterIds.value)
}

function clearSelection() {
  selectedIds.value = []
}

function seedSelection() {
  if (props.currentChapterId && !isCached(props.mangaId, props.currentChapterId)) {
    selectedIds.value = [props.currentChapterId]
    return
  }
  selectedIds.value = []
}

async function saveSelected() {
  if (!loggedIn.value || saving.value || selectedCount.value === 0) return

  saving.value = true
  progress.value = { chapterId: pendingIds.value[0] ?? '', completed: 0, total: selectedCount.value }
  abortController = new AbortController()

  try {
    const result = await cacheChapters(
      props.mangaId,
      pendingIds.value,
      (next) => {
        progress.value = next
      },
      abortController.signal
    )

    if (result.saved.length > 0 && result.failed.length === 0) {
      toast.add({
        title: result.saved.length === 1 ? 'Chapter saved' : `${result.saved.length} chapters saved`,
        description: 'Available offline on this device.',
        color: 'success',
        icon: 'i-lucide-download'
      })
      emit('close')
      return
    }

    if (result.failed.length > 0) {
      toast.add({
        title: 'Some chapters could not be saved',
        description: result.failed[0]?.error ?? 'Please try again.',
        color: 'error',
        icon: 'i-lucide-alert-circle'
      })
      selectedIds.value = result.failed.map(item => item.chapterId)
      return
    }

    toast.add({
      title: 'Already saved',
      description: 'Those chapters are already on this device.',
      color: 'neutral',
      icon: 'i-lucide-check'
    })
    emit('close')
  } catch (error) {
    if (abortController?.signal.aborted) return
    toast.add({
      title: 'Download failed',
      description: error instanceof Error ? error.message : 'Please try again.',
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    saving.value = false
    progress.value = null
    abortController = null
  }
}

function requestClose() {
  if (saving.value) {
    abortController?.abort()
  }
  emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) {
    requestClose()
  }
}

watch(() => props.open, async (open) => {
  if (!open) {
    abortController?.abort()
    saving.value = false
    progress.value = null
    return
  }
  await refreshCachedChapters()
  seedSelection()
  await nextTick()
  closeButton.value?.querySelector('button')?.focus()
  const current = listEl.value?.querySelector('[data-current="true"]')
  current?.scrollIntoView({ block: 'center' })
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  abortController?.abort()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="sheet-up">
      <div
        v-if="open"
        class="fixed inset-0 z-[101]"
      >
        <button
          type="button"
          class="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
          aria-label="Close download picker"
          @click="requestClose"
        />
        <aside
          id="download-picker"
          class="absolute left-0 right-0 bottom-0 max-h-[min(78dvh,36rem)] border-t flex flex-col clip-cut-sm shadow-2xl"
          :class="shellClass"
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-picker-title"
        >
          <div
            class="flex items-center justify-between px-4 py-3 border-b"
            :class="onDark ? 'border-white/10' : 'border-default'"
          >
            <div class="flex items-center gap-3 min-w-0">
              <h2
                id="download-picker-title"
                class="font-display text-sm uppercase tracking-wider"
                :class="onDark ? 'text-primary' : 'text-highlighted'"
              >
                Save offline
              </h2>
              <span
                class="font-mono text-xs"
                :class="onDark ? 'text-white/50' : 'text-muted'"
              >
                {{ chapters.length }}
              </span>
            </div>
            <div class="flex items-center gap-1">
              <ReaderRavenButton
                variant="ghost"
                color="neutral"
                size="xs"
                :class="onDark ? 'text-white hover:bg-white/10' : ''"
                :icon="sortDesc ? 'i-lucide-arrow-down-wide-narrow' : 'i-lucide-arrow-up-wide-narrow'"
                @click="sortDesc = !sortDesc"
              >
                {{ sortDesc ? 'Desc' : 'Asc' }}
              </ReaderRavenButton>
              <span ref="closeButton">
                <ReaderRavenButton
                  variant="ghost"
                  color="neutral"
                  size="sm"
                  icon="i-lucide-x"
                  :class="onDark ? 'text-white hover:bg-white/10' : ''"
                  aria-label="Close download picker"
                  @click="requestClose"
                />
              </span>
            </div>
          </div>

          <div
            v-if="!loggedIn"
            class="px-4 py-6 space-y-4"
          >
            <p
              class="text-sm"
              :class="onDark ? 'text-white/70' : 'text-muted'"
            >
              Sign in to save chapters on this device for offline reading.
            </p>
            <ReaderRavenButton
              color="primary"
              icon="i-lucide-log-in"
              :to="signInUrl"
            >
              Sign in
            </ReaderRavenButton>
          </div>

          <template v-else>
            <div
              class="flex flex-wrap gap-2 px-4 py-3 border-b"
              :class="onDark ? 'border-white/10' : 'border-default'"
            >
              <ReaderRavenButton
                variant="outline"
                color="neutral"
                size="xs"
                :disabled="saving"
                :class="onDark ? 'text-white ring-white/20' : ''"
                @click="selectUndownloaded"
              >
                Not saved
              </ReaderRavenButton>
              <ReaderRavenButton
                v-if="currentChapterId"
                variant="outline"
                color="neutral"
                size="xs"
                :disabled="saving"
                :class="onDark ? 'text-white ring-white/20' : ''"
                @click="selectFromCurrent"
              >
                From this chapter
              </ReaderRavenButton>
              <ReaderRavenButton
                variant="ghost"
                color="neutral"
                size="xs"
                :disabled="saving || selectedIds.length === 0"
                :class="onDark ? 'text-white hover:bg-white/10' : ''"
                @click="clearSelection"
              >
                Clear
              </ReaderRavenButton>
            </div>

            <div
              ref="listEl"
              class="flex-1 overflow-y-auto divide-y"
              :class="onDark ? 'divide-white/10' : 'divide-default'"
            >
              <label
                v-for="chapter in sortedChapters"
                :key="chapter.id"
                class="flex items-center gap-3 px-4 py-3"
                :class="chapter.id === currentChapterId
                  ? (onDark ? 'bg-white/5' : 'bg-muted/60')
                  : ''"
                :data-current="chapter.id === currentChapterId ? 'true' : undefined"
              >
                <UCheckbox
                  :model-value="isCached(mangaId, chapter.id) || isSelected(chapter.id)"
                  :disabled="saving || isCached(mangaId, chapter.id)"
                  @update:model-value="toggleChapter(chapter.id, $event)"
                />
                <span
                  class="font-mono text-sm w-10 shrink-0"
                  :class="onDark ? 'text-white/60' : 'text-muted'"
                >
                  {{ chapter.chapterNumber }}
                </span>
                <span class="text-sm font-medium truncate min-w-0 flex-1">
                  {{ chapter.title }}
                </span>
                <span
                  class="font-mono text-[11px] shrink-0"
                  :class="onDark ? 'text-white/40' : 'text-muted'"
                >
                  <template v-if="isCached(mangaId, chapter.id)">Saved</template>
                  <template v-else>{{ chapter.pagesCount }} pg</template>
                </span>
              </label>
            </div>

            <div
              class="px-4 py-3 border-t space-y-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              :class="onDark ? 'border-white/10' : 'border-default'"
            >
              <p
                v-if="progress"
                class="font-mono text-xs"
                :class="onDark ? 'text-white/60' : 'text-muted'"
              >
                Saving {{ Math.min(progress.completed + 1, progress.total) }} of {{ progress.total }}
              </p>
              <UProgress
                v-if="progress && progress.total > 0"
                :model-value="progress.completed"
                :max="progress.total"
                size="xs"
              />
              <ReaderRavenButton
                color="primary"
                icon="i-lucide-download"
                class="w-full"
                :loading="saving"
                :disabled="selectedCount === 0"
                @click="saveSelected"
              >
                {{ selectedCount === 1 ? 'Save 1 chapter' : `Save ${selectedCount} chapters` }}
              </ReaderRavenButton>
            </div>
          </template>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sheet-up-enter-active,
.sheet-up-leave-active {
  transition: opacity 0.25s ease;
}

.sheet-up-enter-active aside,
.sheet-up-leave-active aside {
  transition: transform 0.3s ease;
}

.sheet-up-enter-from,
.sheet-up-leave-to {
  opacity: 0;
}

.sheet-up-enter-from aside,
.sheet-up-leave-to aside {
  transform: translateY(100%);
}
</style>
