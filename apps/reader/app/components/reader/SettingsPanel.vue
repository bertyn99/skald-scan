<template>
  <Transition name="slide-right">
    <div
      v-if="open"
      class="fixed top-0 right-0 bottom-0 z-[101] w-80 bg-elevated border-l border-default flex flex-col clip-cut-sm"
    >
      <!-- Header -->
      <div class="flex items-center justify-between px-4 py-3 border-b border-default">
        <h2 class="font-display text-sm text-primary uppercase tracking-wider">
          Reader Settings
        </h2>
        <ReaderRavenButton
          variant="ghost"
          color="neutral"
          size="sm"
          icon="i-lucide-x"
          class="hover:bg-muted"
          @click="emit('close')"
        />
      </div>

      <!-- Scrollable content -->
      <div class="flex-1 overflow-y-auto px-4 py-4 space-y-6">
        <!-- Scope toggle (authenticated only, series context) -->
        <div
          v-if="hasSeriesContext"
          class="space-y-2"
        >
          <p class="text-xs text-muted uppercase tracking-wider">
            Apply to
          </p>
          <div class="flex gap-2">
            <ReaderRavenButton
              size="sm"
              :variant="seriesScope ? 'ghost' : 'solid'"
              color="neutral"
              class="flex-1"
              @click="seriesScope = false"
            >
              All series
            </ReaderRavenButton>
            <ReaderRavenButton
              size="sm"
              :variant="seriesScope ? 'solid' : 'ghost'"
              color="neutral"
              class="flex-1"
              @click="seriesScope = true"
            >
              This series
            </ReaderRavenButton>
          </div>
          <button
            v-if="seriesPrefs"
            class="text-xs text-muted hover:text-primary underline"
            @click="onResetSeries"
          >
            Reset this series to global
          </button>
        </div>

        <!-- Reading mode -->
        <div class="space-y-2">
          <p class="text-xs text-muted uppercase tracking-wider">
            Reading Mode
          </p>
          <div class="grid grid-cols-2 gap-2">
            <ReaderRavenButton
              v-for="opt in modeOptions"
              :key="opt.value"
              size="sm"
              :variant="currentPrefs.readingMode === opt.value ? 'solid' : 'ghost'"
              color="neutral"
              :active="currentPrefs.readingMode === opt.value"
              class="justify-start"
              @click="onUpdate({ readingMode: opt.value })"
            >
              <UIcon
                :name="opt.icon"
                class="size-4 mr-1"
              />
              {{ opt.label }}
            </ReaderRavenButton>
          </div>
        </div>

        <!-- Image quality -->
        <div class="space-y-2">
          <p class="text-xs text-muted uppercase tracking-wider">
            Image Quality
          </p>
          <div class="flex gap-2">
            <ReaderRavenButton
              v-for="opt in qualityOptions"
              :key="opt.value"
              size="sm"
              :variant="currentPrefs.quality === opt.value ? 'solid' : 'ghost'"
              color="neutral"
              :active="currentPrefs.quality === opt.value"
              class="flex-1"
              @click="onUpdate({ quality: opt.value })"
            >
              {{ opt.label }}
            </ReaderRavenButton>
          </div>
        </div>

        <!-- Prefetch toggle -->
        <div class="space-y-2">
          <p class="text-xs text-muted uppercase tracking-wider">
            Next chapter
          </p>
          <div class="flex items-center justify-between bg-muted/50 rounded-lg px-3 py-2 gap-3">
            <div class="min-w-0">
              <p class="text-sm text-white">Prefetch next chapter</p>
              <p class="text-xs text-white/50 leading-snug">
                Loads the first pages of the next chapter while you read. Does not save chapters offline.
              </p>
            </div>
            <USwitch
              :model-value="currentPrefs.precacheEnabled"
              @update:model-value="onUpdate({ precacheEnabled: $event })"
            />
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { ReadingMode, ImageQuality } from '@skald-scan/shared'

const props = defineProps<{
  open: boolean
  mangaId: string
}>()

const emit = defineEmits<{
  close: []
}>()

const { currentPrefs, seriesPrefs, updatePrefs, deleteSeriesPrefs } = useReadingPreferences(() => props.mangaId)

const seriesScope = ref(false)
const hasSeriesContext = computed(() => !!props.mangaId)

const modeOptions = [
  { value: ReadingMode.RtlPaged, label: 'RTL Paged', icon: 'i-lucide-arrow-right' },
  { value: ReadingMode.LtrPaged, label: 'LTR Paged', icon: 'i-lucide-arrow-left' },
  { value: ReadingMode.ContinuousVertical, label: 'Vertical', icon: 'i-lucide-arrow-down' },
  { value: ReadingMode.PagedWebtoon, label: 'Webtoon', icon: 'i-lucide-gallery-vertical-end' }
] as const

const qualityOptions = [
  { value: ImageQuality.Low, label: 'Low' },
  { value: ImageQuality.Standard, label: 'Standard' },
  { value: ImageQuality.High, label: 'High' }
] as const

async function onUpdate(prefs: Partial<{ readingMode: ReadingMode, quality: ImageQuality, precacheEnabled: boolean }>) {
  await updatePrefs(prefs, seriesScope.value)
}

async function onResetSeries() {
  await deleteSeriesPrefs()
  seriesScope.value = false
}
</script>

<style scoped>
.slide-right-enter-active,
.slide-right-leave-active {
  transition: transform 0.3s ease;
}

.slide-right-enter-from,
.slide-right-leave-to {
  transform: translateX(100%);
}
</style>
