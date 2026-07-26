<template>
  <NuxtLink
    :to="`/read/${mangaId}/${chapterId}`"
    class="group block focus-visible:outline-none"
  >
    <UCard
      variant="subtle"
      :ui="{
        root: 'clip-cut-sm overflow-hidden ring-primary/25 hover:ring-primary/50 transition-all duration-200 group-hover:shadow-[0_4px_16px_rgba(0,0,0,0.4)] divide-y-0',
        body: 'p-4'
      }"
    >
      <div class="flex gap-4">
        <div class="corners w-16 h-24 shrink-0 overflow-hidden bg-hud">
          <span class="corner-tr" />
          <span class="corner-bl" />
          <img
            v-if="displayCoverUrl"
            :src="displayCoverUrl"
            :alt="title"
            class="w-full h-full object-cover"
            loading="lazy"
          >
          <div
            v-else
            class="w-full h-full flex items-center justify-center"
          >
            <UIcon
              name="i-lucide-book-open"
              class="w-6 h-6 text-primary/30"
            />
          </div>
        </div>

        <div class="flex-1 min-w-0 flex flex-col justify-center gap-1.5">
          <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-primary">
            Resume
          </p>
          <h3 class="font-display font-semibold truncate text-highlighted group-hover:text-primary transition-colors">
            {{ title }}
          </h3>
          <p class="font-mono text-xs text-muted">
            Ch. {{ chapterNumber }} · Page {{ lastPageRead + 1 }}
          </p>
          <ReaderProgressBar
            v-if="chapterCount && chapterCount > 0"
            :percent="readPercent"
            size="sm"
            :chapter="`Ch. ${chapterNumber}`"
          />
        </div>

        <div class="flex items-center shrink-0 gap-1 text-primary">
          <span class="hidden sm:inline font-display text-sm font-semibold">Continue</span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 group-hover:translate-x-1 transition-transform motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
          />
        </div>
      </div>
    </UCard>
  </NuxtLink>
</template>

<script setup lang="ts">
const props = defineProps<{
  mangaId: string
  title: string
  coverUrl: string | null
  chapterId: string
  chapterNumber: number
  lastPageRead: number
  chapterCount?: number
}>()

const displayCoverUrl = computed(() => mangaCoverUrl(props.mangaId, props.coverUrl))

const readPercent = computed(() => {
  if (!props.chapterCount || props.chapterCount <= 0) return 0
  return Math.min(100, Math.round((props.chapterNumber / props.chapterCount) * 100))
})
</script>
