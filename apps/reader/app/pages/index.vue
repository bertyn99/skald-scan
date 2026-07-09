<template>
  <UContainer class="py-16 md:py-24 text-center max-w-3xl mx-auto space-y-8 relative">
    <div class="dot-grid absolute inset-0 opacity-5 text-primary pointer-events-none" />

    <div class="relative space-y-6">
      <!-- Angular accent bar -->
      <div class="w-1 h-6 bg-primary clip-cut-sm mx-auto" />

      <UIcon
        name="i-lucide-book-open"
        class="w-16 h-16 text-primary mx-auto"
      />

      <h1 class="font-display text-4xl md:text-5xl font-bold tracking-tight text-gradient-primary">
        Welcome to Skald Scan
      </h1>

      <p class="text-lg text-muted max-w-2xl mx-auto">
        Your next generation, self-hosted manga reader. High performance, native feeling, and completely offline capable.
      </p>
    </div>

    <div class="relative flex items-center justify-center gap-4 pt-4">
      <ReaderRavenButton
        size="xl"
        color="primary"
        to="/library"
        icon="i-lucide-library"
      >
        Go to Library
      </ReaderRavenButton>
      <ReaderRavenButton
        size="xl"
        variant="outline"
        color="neutral"
        to="/search"
        icon="i-lucide-search"
      >
        Discover manga
      </ReaderRavenButton>
    </div>
  </UContainer>
</template>

<script setup lang="ts">
useHead({ title: 'Skald Scan - Home' })
</script>
