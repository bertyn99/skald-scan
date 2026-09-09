<template>
  <UApp>
    <AuthAccessDenied v-if="error.statusCode === 403" />
    <UError
      v-else
      :error="error"
      redirect="/"
    />
  </UApp>
</template>

<script setup lang="ts">
import type { NuxtError } from '#app'

defineProps<{
  error: NuxtError
}>()
</script>
