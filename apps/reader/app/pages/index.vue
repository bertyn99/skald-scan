<template>
  <section class="relative min-h-[calc(100dvh-var(--ui-header-height))] overflow-hidden">
    <div class="absolute inset-0 z-0">
      <img
        src="/ember-raven-hero-atmosphere.jpg"
        alt=""
        class="w-full h-full object-cover opacity-40"
      >
      <div class="absolute inset-0 bg-gradient-to-r from-default via-default/90 to-default/40" />
      <div class="absolute inset-0 bg-gradient-to-t from-default via-transparent to-default/60" />
      <div class="absolute inset-0 dot-grid opacity-[0.08] text-primary pointer-events-none" />
    </div>

    <UContainer class="relative z-10 grid lg:grid-cols-12 gap-10 lg:gap-12 items-center py-16 md:py-20 min-h-[calc(100dvh-var(--ui-header-height))]">
      <div class="lg:col-span-6 space-y-6 max-w-xl">
        <div class="section-accent" />

        <h1 class="font-display text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.1]">
          <span class="text-highlighted">Skald</span>
          <span class="text-gradient-primary"> Scan</span>
        </h1>

        <p class="text-base md:text-lg text-muted leading-relaxed max-w-[40ch]">
          Self-hosted manga archive. Fast pages, offline cache, and a HUD that stays out of the way.
        </p>

        <div class="flex flex-wrap gap-3 pt-2">
          <ReaderRavenButton
            size="lg"
            color="primary"
            to="/browse"
            icon="i-lucide-compass"
            glow
          >
            Browse catalog
          </ReaderRavenButton>
          <ReaderRavenButton
            size="lg"
            variant="outline"
            color="neutral"
            to="/library"
            icon="i-lucide-star"
          >
            My Library
          </ReaderRavenButton>
        </div>
      </div>

      <div class="lg:col-span-6 relative hidden md:block">
        <div class="relative mx-auto max-w-md corners scanline">
          <span class="corner-tr" />
          <span class="corner-bl" />
          <div class="aspect-[4/5] overflow-hidden bg-elevated ring ring-default">
            <img
              src="/ember-raven-logo-v6.svg"
              alt="Ember Raven mark"
              class="w-full h-full object-contain p-16 opacity-90"
            >
            <div class="cover-grid !opacity-40" />
          </div>
          <div class="absolute -bottom-3 -right-3 clip-cut-sm bg-primary px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-inverted">
            Archive online
          </div>
        </div>
      </div>
    </UContainer>
  </section>
</template>

<script setup lang="ts">
useSeoMeta({
  title: 'Skald Scan',
  description: 'Self-hosted manga archive. Fast pages, offline cache, and a HUD that stays out of the way.',
  ogTitle: 'Skald Scan',
  ogDescription: 'Self-hosted manga archive. Fast pages, offline cache, and a HUD that stays out of the way.',
  ogImage: '/ember-raven-hero-atmosphere.jpg',
  twitterImage: '/ember-raven-hero-atmosphere.jpg'
})

useSchemaOrg([
  defineWebPage({
    name: 'Skald Scan',
    description: 'Self-hosted manga archive. Fast pages, offline cache, and a HUD that stays out of the way.'
  })
])
</script>
