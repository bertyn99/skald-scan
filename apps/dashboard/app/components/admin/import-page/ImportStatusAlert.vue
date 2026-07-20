<template>
  <UAlert
    :color="status.error ? 'error' : status.progress ? 'info' : 'success'"
    variant="subtle"
    :icon="status.error ? 'i-lucide-alert-circle' : status.progress ? 'i-lucide-loader-2' : 'i-lucide-check-circle'"
    :title="status.title"
    :description="status.message"
    :ui="{ icon: status.progress ? 'animate-spin' : undefined }"
    :actions="status.libraryLink ? [{ label: 'Open manga', to: status.libraryLink, color: 'neutral', variant: 'outline' }] : undefined"
  />
</template>

<script setup lang="ts">
import type { ImportStatus } from './types'

defineProps<{
  status: ImportStatus
}>()
</script>
