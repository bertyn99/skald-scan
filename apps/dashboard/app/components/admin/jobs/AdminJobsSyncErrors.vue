<script setup lang="ts">
import type { JobsResponse } from '~/types/admin-jobs'

defineProps<{
  syncErrors: JobsResponse['syncErrors']
}>()
</script>

<template>
  <UCard
    v-if="syncErrors.length"
    variant="subtle"
  >
    <template #header>
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="font-semibold">
            Manga sync errors
          </h2>
          <p class="text-xs text-muted mt-0.5">
            Source rows reporting a last sync failure.
          </p>
        </div>
        <UBadge
          color="error"
          variant="subtle"
        >
          {{ syncErrors.length }}
        </UBadge>
      </div>
    </template>

    <ul class="space-y-3">
      <li
        v-for="item in syncErrors"
        :key="`${item.mangaId}-${item.sourceId}`"
        class="rounded-md border border-default px-3 py-2"
      >
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <NuxtLink
            :to="`/admin/library/${item.mangaId}`"
            class="font-medium text-primary hover:underline"
          >
            {{ item.mangaId }}
          </NuxtLink>
          <UBadge
            color="neutral"
            variant="subtle"
            size="xs"
          >
            {{ item.sourceId }}
          </UBadge>
          <UBadge
            v-if="item.syncStatus"
            :color="item.syncStatus === 'error' ? 'error' : 'warning'"
            variant="subtle"
            size="xs"
          >
            {{ item.syncStatus }}
          </UBadge>
        </div>
        <p class="text-sm text-muted mt-1 wrap-break-word">
          {{ item.lastError }}
        </p>
      </li>
    </ul>
  </UCard>
</template>
