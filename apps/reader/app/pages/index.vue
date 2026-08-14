<template>
  <UContainer class="py-8 space-y-12">
    <div
      v-if="discoverPending"
      class="space-y-10"
    >
      <USkeleton class="h-48 md:h-64 clip-cut-sm" />
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
        <USkeleton
          v-for="n in 8"
          :key="n"
          class="aspect-[2/3] clip-cut-sm"
        />
      </div>
    </div>

    <template v-else-if="discover">
      <ReaderFeaturedHero
        v-if="featuredManga"
        :manga-id="featuredManga.id"
        :title="featuredManga.title"
        :cover-url="featuredManga.coverUrl"
        :status="featuredManga.status"
        :description="featuredDescription"
        :continue-to="featuredContinueTo"
        :details-to="`/manga/${featuredManga.id}`"
        :continue-label="featuredContinueLabel"
      />

      <section v-if="discover.popular.length > 0">
        <ReaderSectionHeader
          overline="Trending"
          title="Popular This Week"
          to="/browse"
        />
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          <ReaderMangaCard
            v-for="manga in discover.popular"
            :key="manga.id"
            :manga="manga"
          />
        </div>
      </section>

      <section v-if="loggedIn && continueItems.length > 0">
        <ReaderSectionHeader
          overline="Resume"
          title="Continue Reading"
          to="/shelf"
        />
        <div
          v-if="continuePending"
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <USkeleton
            v-for="n in 3"
            :key="n"
            class="h-28 clip-cut-sm"
          />
        </div>
        <div
          v-else
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <ReaderContinueCard
            v-for="item in continueItems"
            :key="item.mangaId"
            :manga-id="item.mangaId"
            :title="item.title"
            :cover-url="item.coverUrl"
            :chapter-id="item.chapterId"
            :chapter-number="item.chapterNumber"
            :last-page-read="item.lastPageRead"
            :chapter-count="item.chapterCount"
          />
        </div>
      </section>

      <section v-if="discover.rising.length > 0">
        <ReaderSectionHeader
          overline="Rising"
          title="On the Rise"
          to="/browse"
        />
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          <ReaderMangaCard
            v-for="manga in discover.rising"
            :key="manga.id"
            :manga="manga"
          />
        </div>
      </section>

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
const {
  discover,
  discoverPending,
  continueItems,
  continuePending,
  loggedIn,
  featuredManga,
  featuredDescription,
  featuredContinueTo,
  featuredContinueLabel
} = useDiscoverHome()

useSeoMeta({
  title: 'Skald Scan',
  description: 'Discover popular manga, rising titles, and genre collections.'
})
</script>
