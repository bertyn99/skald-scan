<template>
  <div class="relative min-h-[100dvh] flex items-center justify-center px-4 py-16 bg-default overflow-hidden">
    <div
      class="pointer-events-none absolute inset-0 opacity-[0.06] text-toned dot-grid"
      aria-hidden="true"
    />

    <div class="relative w-full max-w-md text-center space-y-5">
      <img
        src="/ember-raven-logo.svg"
        alt=""
        class="size-14 mx-auto opacity-80"
        width="56"
        height="56"
      >
      <UIcon
        name="i-lucide-shield-alert"
        class="size-10 text-warning mx-auto"
      />
      <div>
        <h1 class="font-display text-2xl font-bold tracking-wide text-highlighted">
          Access denied
        </h1>
        <p class="text-muted mt-2">
          This console is for admin accounts only.
        </p>
      </div>
      <UButton
        to="/auth/sign-in"
        color="primary"
        class="glow-sweep font-display font-bold uppercase tracking-wider"
      >
        Sign in with admin account
      </UButton>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: false })
</script>
