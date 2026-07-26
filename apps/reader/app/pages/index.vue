<template>
  <UContainer class="py-8 space-y-10">
    <ReaderContinueStrip
      v-if="continueItem"
      :manga-id="continueItem.mangaId"
      :chapter-id="continueItem.chapterId"
    />

    <div v-if="discoverPending" class="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <USkeleton v-for="n in 8" :key="n" class="h-52" />
    </div>

    <template v-else-if="discover">
      <ReaderTitleRail
        title="Popular"
        :manga="discover.popular"
        see-all-to="/browse?sort=popular"
      />
      <ReaderTitleRail
        title="Rising"
        :manga="discover.rising"
        see-all-to="/browse?sort=trending"
      />
      <ReaderTitleRail
        v-for="rail in discover.byCategory"
        :key="rail.category"
        :title="rail.label"
        :manga="rail.manga"
        :see-all-to="`/browse?category=${rail.category}`"
      />
    </template>
  </UContainer>
</template>

<script setup lang="ts">
const { discover, discoverPending, continueItem } = useDiscoverHome()

useSeoMeta({
  title: 'Skald Scan',
  description: 'Discover popular manga, rising titles, and genre collections.'
})
</script>
