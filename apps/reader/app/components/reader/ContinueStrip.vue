<script setup lang="ts">
defineProps<{
  mangaId: string
  chapterId: string
  title?: string
}>()
</script>

<template>
  <section class="space-y-3">
    <h2 class="font-display text-lg font-semibold text-highlighted">
      Continue Reading
    </h2>
    <ReaderContinueCard
      :manga-id="mangaId"
      :chapter-id="chapterId"
      :title="title"
    />
  </section>
</template>
