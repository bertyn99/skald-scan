<script setup lang="ts">
import type { ChapterSummary } from '@skald-scan/shared'

const props = defineProps<{
  open: boolean
  mangaId: string
  chapters: ChapterSummary[]
  currentChapterId: string
  readChapterIds?: Set<string>
  offlineMode?: boolean
}>()

const emit = defineEmits<{
  close: []
  select: [chapterId: string]
}>()

const sortDesc = ref(true)
const listEl = ref<HTMLElement | null>(null)
const closeButton = ref<HTMLElement | null>(null)

const sortedChapters = computed(() => {
  const list = [...props.chapters]
  list.sort((a, b) =>
    sortDesc.value
      ? b.chapterNumber - a.chapterNumber
      : a.chapterNumber - b.chapterNumber
  )
  return list
})

const readIds = computed(() => props.readChapterIds ?? new Set<string>())

function onSelect(chapterId: string) {
  emit('select', chapterId)
  emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) {
    emit('close')
  }
}

watch(() => props.open, async (open) => {
  if (!open) return
  await nextTick()
  closeButton.value?.querySelector('button')?.focus()
  const current = listEl.value?.querySelector('[data-current="true"]')
  current?.scrollIntoView({ block: 'center' })
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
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
          aria-label="Close chapter list"
          @click="emit('close')"
        />
        <aside
          id="chapter-picker"
          class="absolute left-0 right-0 bottom-0 max-h-[min(70dvh,32rem)] bg-black/95 border-t border-white/10 flex flex-col clip-cut-sm shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chapter-picker-title"
        >
          <div class="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <div class="flex items-center gap-3 min-w-0">
              <h2
                id="chapter-picker-title"
                class="font-display text-sm text-primary uppercase tracking-wider"
              >
                Chapters
              </h2>
              <span class="font-mono text-xs text-white/50">{{ chapters.length }}</span>
            </div>
            <div class="flex items-center gap-1">
              <ReaderRavenButton
                variant="ghost"
                color="neutral"
                size="xs"
                class="text-white hover:bg-white/10"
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
                  class="text-white hover:bg-white/10"
                  aria-label="Close chapter list"
                  @click="emit('close')"
                />
              </span>
            </div>
          </div>

          <UAlert
            v-if="offlineMode"
            color="neutral"
            variant="subtle"
            icon="i-lucide-wifi-off"
            title="Offline mode"
            description="Showing downloaded chapters only."
            class="mx-4 mt-3"
          />

          <div
            ref="listEl"
            class="flex-1 overflow-y-auto divide-y divide-white/10"
          >
            <button
              v-for="chapter in sortedChapters"
              :key="chapter.id"
              type="button"
              class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/5 transition-colors border-l-2"
              :class="chapter.id === currentChapterId
                ? 'border-primary bg-white/5'
                : 'border-transparent'"
              :data-current="chapter.id === currentChapterId ? 'true' : undefined"
              :aria-current="chapter.id === currentChapterId ? 'true' : undefined"
              @click="onSelect(chapter.id)"
            >
              <UIcon
                v-if="readIds.has(chapter.id)"
                name="i-lucide-check"
                class="size-4 text-primary shrink-0"
              />
              <span
                v-else
                class="w-4 shrink-0"
              />
              <span class="font-mono text-sm text-white/60 w-10 shrink-0">{{ chapter.chapterNumber }}</span>
              <span class="text-sm font-medium text-white truncate">{{ chapter.title }}</span>
              <span class="ml-auto font-mono text-[11px] text-white/40 shrink-0">{{ chapter.pagesCount }} pg</span>
            </button>
          </div>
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
