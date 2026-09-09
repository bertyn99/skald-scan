<script setup lang="ts">
const HERO_SRC = '/ember-raven-hero-atmosphere.jpg'
</script>

<template>
  <section
    class="relative isolate overflow-hidden bg-[#0A0A0B]"
    aria-labelledby="landing-hero-heading"
  >
    <img
      :src="HERO_SRC"
      alt="A stone monolith carved with a glowing raven, surrounded by floating manga pages"
      width="1584"
      height="672"
      fetchpriority="high"
      decoding="async"
      class="absolute inset-0 size-full object-cover object-center"
    >

    <div
      class="absolute inset-0 bg-gradient-to-r from-[#0A0A0B]/85 via-[#0A0A0B]/40 to-transparent"
      aria-hidden="true"
    />
    <div
      class="absolute inset-0 bg-gradient-to-t from-default via-transparent to-[#0A0A0B]/30"
      aria-hidden="true"
    />

    <UContainer class="relative z-10 flex min-h-[14rem] md:min-h-[24rem] lg:min-h-[28rem] items-end md:items-center pb-6 pt-4 md:py-10">
      <div class="max-w-xl">
        <p class="font-mono text-xs font-semibold text-primary uppercase tracking-[0.2em] mb-2 md:mb-3">
          Ember Raven archive
        </p>
        <h1
          id="landing-hero-heading"
          class="font-display text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-[#FAFAF9] leading-[1.1] pb-1"
        >
          Skald Scan
        </h1>
        <p class="mt-3 text-sm md:text-base leading-relaxed text-[#D4D4D8] max-w-md">
          Popular titles, rising series, and genre collections. Start anywhere.
        </p>
        <div class="mt-6">
          <ReaderRavenButton
            to="/browse"
            color="primary"
            glow
            icon="i-lucide-compass"
          >
            Browse titles
          </ReaderRavenButton>
        </div>
      </div>
    </UContainer>
  </section>
</template>
