<template>
  <div class="space-y-8">
    <div
      v-for="batch in batches"
      :key="batch.sourceId"
      class="space-y-3"
    >
      <div class="flex items-center gap-2 flex-wrap">
        <UBadge
          color="neutral"
          variant="subtle"
        >
          {{ batch.sourceName }}
        </UBadge>
        <template v-if="batch.error">
          <UBadge
            color="error"
            variant="subtle"
            icon="i-lucide-alert-triangle"
          >
            Error
          </UBadge>
          <span class="text-xs text-muted">{{ batch.error }}</span>
        </template>
        <span
          v-else
          class="text-xs text-muted"
        >
          {{ batch.results.length }} result{{ batch.results.length === 1 ? '' : 's' }} · {{ batch.durationMs }}ms
        </span>
      </div>

      <div
        v-if="batch.results.length > 0"
        class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        <UCard
          v-for="result in batch.results"
          :key="`${batch.sourceId}-${result.id}`"
          variant="subtle"
          :ui="{ body: 'p-4' }"
        >
          <div class="flex gap-3">
            <AdminImportCoverImage
              :cover-url="result.coverUrl"
              :alt="result.title"
            />

            <div class="min-w-0 flex-1 space-y-2">
              <div>
                <h3 class="text-sm font-semibold leading-snug line-clamp-2">
                  {{ result.title }}
                </h3>
                <p
                  v-if="result.status"
                  class="text-xs text-muted mt-1 capitalize"
                >
                  {{ result.status }}
                </p>
              </div>

              <p
                v-if="result.description"
                class="text-xs text-toned line-clamp-2"
              >
                {{ result.description }}
              </p>

              <UButton
                size="xs"
                color="primary"
                variant="outline"
                icon="i-lucide-download"
                :loading="importingKey === `${batch.sourceId}:${result.id}`"
                :disabled="!!importingKey"
                @click="emit('import', result, batch.sourceId)"
              >
                {{ importingKey === `${batch.sourceId}:${result.id}` ? 'Importing...' : 'Import' }}
              </UButton>
            </div>
          </div>
        </UCard>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { SourceSearchBatch, SourceSearchResult } from './types'

defineProps<{
  batches: SourceSearchBatch[]
  importingKey: string | null
}>()

const emit = defineEmits<{
  import: [result: SourceSearchResult, sourceId: string]
}>()
</script>
