<template>
  <span
    v-if="show"
    class="inline-flex items-center gap-1 text-xs text-success"
  >
    <UIcon
      name="i-lucide-wifi-off"
      class="size-3"
    />
    Available offline
  </span>
</template>

<script setup lang="ts">
const props = defineProps<{
  mangaId: string
  chapterId: string
}>()

const { isCached, refreshCachedChapters, cachedChapterIds } = useOfflineCache()

// Refresh cache list on mount so the badge reflects reality
onMounted(() => {
  refreshCachedChapters()
})

const show = computed(() =>
  isCached(props.mangaId, props.chapterId)
)

// Reactively update when the cached set changes
watch(cachedChapterIds, () => {
  // trigger reactivity — `show` already depends on cachedChapterIds via isCached
}, { deep: true })
</script>
