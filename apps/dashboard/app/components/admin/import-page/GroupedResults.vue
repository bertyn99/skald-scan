<template>
  <div class="space-y-6">
    <UCard
      v-for="(group, groupIndex) in groups"
      :key="group.matchKey ?? group.metadataMatchKey ?? groupIndex"
      variant="subtle"
      :ui="{ body: 'p-4 space-y-4' }"
    >
      <div class="space-y-1">
        <h3 class="text-base font-semibold leading-snug">
          {{ group.originalTitle ?? group.entries[0]?.title }}
        </h3>
        <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span v-if="group.author">{{ group.author }}</span>
          <span v-if="group.author && group.startYear">·</span>
          <span v-if="group.startYear">{{ group.startYear }}</span>
          <UBadge
            v-if="group.originalLang"
            color="neutral"
            variant="subtle"
            size="xs"
          >
            {{ group.originalLang }}
          </UBadge>
          <UBadge
            v-if="group.entries.length > 1"
            color="primary"
            variant="subtle"
            size="xs"
          >
            {{ group.entries.length }} sources
          </UBadge>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div
          v-for="entry in group.entries"
          :key="`${entry.sourceId}-${entry.id}`"
          class="flex gap-3 rounded-lg border border-default p-3"
        >
          <AdminImportCoverImage
            :cover-url="entry.coverUrl"
            :alt="entry.title"
            size="sm"
          />

          <div class="min-w-0 flex-1 space-y-2">
            <div>
              <p class="text-sm font-medium leading-snug line-clamp-2">
                {{ entry.title }}
              </p>
              <div class="flex flex-wrap items-center gap-1.5 mt-1">
                <UBadge
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  {{ entry.sourceName }}
                </UBadge>
                <span
                  v-if="entry.chapterCount != null"
                  class="text-xs text-muted"
                >
                  {{ entry.chapterCount }} ch.
                </span>
              </div>
              <p
                v-if="entry.availableLocales.length > 0"
                class="text-xs text-toned mt-1"
              >
                {{ entry.availableLocales.join(', ') }}
              </p>
            </div>

            <UButton
              size="xs"
              color="primary"
              variant="outline"
              icon="i-lucide-download"
              :loading="importingKey === `${entry.sourceId}:${entry.id}`"
              :disabled="!!importingKey"
              @click="emit('import', entry, entry.sourceId)"
            >
              Import
            </UButton>
          </div>
        </div>
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import type { EnrichedSearchResult, MangaSearchGroup } from './types'

defineProps<{
  groups: MangaSearchGroup[]
  importingKey: string | null
}>()

const emit = defineEmits<{
  import: [entry: EnrichedSearchResult, sourceId: string]
}>()
</script>
