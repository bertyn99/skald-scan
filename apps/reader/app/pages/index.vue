<template>
  <div>
    <ReaderLandingHero />

    <UContainer class="py-4 md:py-8 space-y-8 md:space-y-12">
      <div
        v-if="homePending"
        class="space-y-10"
      >
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          <USkeleton
            v-for="n in 8"
            :key="n"
            class="aspect-[2/3] clip-cut-sm"
          />
        </div>
      </div>

      <template v-else-if="home">
        <template
          v-for="section in home.sections"
          :key="section.id"
        >
          <ReaderFeaturedHero
            v-if="section.type === 'featured' && section.manga"
            :manga-id="section.manga.id"
            :title="section.manga.title"
            :cover-url="section.manga.coverUrl"
            :status="section.manga.status"
            :description="section.description"
            :overline="section.overline"
            :continue-to="featuredContinueTo"
            :details-to="`/manga/${section.manga.id}`"
            :continue-label="featuredContinueLabel"
          />

          <section v-else-if="section.type === 'continue_reading' && loggedIn && continueItems.length > 0">
            <ReaderSectionHeader
              :overline="section.overline"
              :title="section.title"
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

          <section v-else-if="section.type === 'curated_rail' || section.type === 'algo_popular' || section.type === 'algo_rising'">
            <ReaderSectionHeader
              :overline="section.overline"
              :title="section.title"
              :to="section.type === 'curated_rail' ? undefined : '/browse'"
            />
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              <ReaderMangaCard
                v-for="manga in section.manga"
                :key="manga.id"
                :manga="manga"
              />
            </div>
          </section>

          <template v-else-if="section.type === 'algo_genres'">
            <ReaderTitleRail
              v-for="rail in section.rails"
              :key="rail.category"
              :title="rail.label"
              :manga="rail.manga"
              :see-all-to="`/browse?category=${rail.category}`"
            />
          </template>
        </template>
      </template>
    </UContainer>
  </div>
</template>

<script setup lang="ts">
import { DEFAULT_OG_IMAGE } from '~/utils/seo'

const {
  home,
  homePending,
  continueItems,
  continuePending,
  loggedIn,
  featuredContinueTo,
  featuredContinueLabel
} = useHomeFeed()

const ogImageUrl = withSiteUrl(DEFAULT_OG_IMAGE.url)

useSeoMeta({
  title: 'Skald Scan',
  description: 'Discover popular manga, rising titles, and genre collections.',
  ogTitle: 'Skald Scan',
  ogDescription: 'Discover popular manga, rising titles, and genre collections.',
  ogImage: ogImageUrl,
  ogImageWidth: DEFAULT_OG_IMAGE.width,
  ogImageHeight: DEFAULT_OG_IMAGE.height,
  ogImageType: DEFAULT_OG_IMAGE.type,
  ogImageAlt: DEFAULT_OG_IMAGE.alt,
  twitterCard: 'summary_large_image',
  twitterImage: ogImageUrl,
  twitterImageAlt: DEFAULT_OG_IMAGE.alt,
  twitterImageWidth: DEFAULT_OG_IMAGE.width,
  twitterImageHeight: DEFAULT_OG_IMAGE.height
})
</script>
