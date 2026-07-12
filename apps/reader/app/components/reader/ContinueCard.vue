<template>
  <NuxtLink
    :to="`/read/${mangaId}/${chapterId}`"
    class="group block"
  >
    <div class="flex gap-4 p-4 bg-surface border border-primary/20 hover:border-primary/40 transition-colors clip-cut-sm">
      <!-- Cover -->
      <div class="w-16 h-24 shrink-0 overflow-hidden rounded-sm bg-muted">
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
            class="w-6 h-6 text-primary/20"
          />
        </div>
      </div>

      <!-- Info -->
      <div class="flex-1 min-w-0 flex flex-col justify-center">
        <h3 class="font-display font-semibold truncate group-hover:text-primary transition-colors">
          {{ title }}
        </h3>
        <p class="text-sm text-muted">
          Chapter {{ chapterNumber }} · Page {{ lastPageRead + 1 }}
        </p>
      </div>

      <!-- CTA -->
      <div class="flex items-center shrink-0">
        <span class="text-sm text-primary font-medium mr-1">Continue</span>
        <UIcon
          name="i-lucide-chevron-right"
          class="size-5 text-primary group-hover:translate-x-1 transition-transform"
        />
      </div>
    </div>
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
}>()

const displayCoverUrl = computed(() => mangaCoverUrl(props.mangaId, props.coverUrl))
</script>
