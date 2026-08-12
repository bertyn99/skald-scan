<script setup lang="ts">
import type { JobQueue, JobStatus } from '~/types/admin-jobs'

const props = defineProps<{
  summary: Record<JobQueue, Record<JobStatus, number>>
  summaryNote?: string
}>()

const queueCards = computed(() => [
  {
    key: 'control',
    label: 'Control',
    description: 'Import, chapter sync, and fallback discovery',
    icon: 'i-lucide-workflow',
    activeCount: props.summary.control.processing,
    stats: [
      { key: 'processing', label: 'Processing', value: props.summary.control.processing },
      { key: 'completed', label: 'Completed', value: props.summary.control.completed },
      { key: 'failed', label: 'Failed', value: props.summary.control.failed },
      { key: 'cancelled', label: 'Cancelled', value: props.summary.control.cancelled }
    ]
  },
  {
    key: 'download',
    label: 'Download',
    description: 'Page downloads and ZIP extraction',
    icon: 'i-lucide-download',
    activeCount: props.summary.download.processing,
    stats: [
      { key: 'processing', label: 'Processing', value: props.summary.download.processing },
      { key: 'completed', label: 'Completed', value: props.summary.download.completed },
      { key: 'failed', label: 'Failed', value: props.summary.download.failed },
      { key: 'cancelled', label: 'Cancelled', value: props.summary.download.cancelled }
    ]
  }
])
</script>

<template>
  <div class="space-y-2">
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <UCard
        v-for="queueCard in queueCards"
        :key="queueCard.key"
        variant="subtle"
      >
        <template #header>
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <UIcon
                :name="queueCard.icon"
                class="size-5 text-primary"
              />
              <div>
                <h2 class="font-semibold">
                  {{ queueCard.label }} queue
                </h2>
                <p class="text-xs text-muted">
                  {{ queueCard.description }}
                </p>
              </div>
            </div>
            <UBadge
              :color="queueCard.activeCount > 0 ? 'warning' : 'success'"
              variant="subtle"
            >
              {{ queueCard.activeCount }} active
            </UBadge>
          </div>
        </template>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div
            v-for="stat in queueCard.stats"
            :key="stat.key"
            class="rounded-md bg-elevated/50 px-3 py-2"
          >
            <p class="text-xs text-muted">
              {{ stat.label }}
            </p>
            <p class="text-xl font-semibold tabular-nums">
              {{ stat.value }}
            </p>
          </div>
        </div>
      </UCard>
    </div>

    <p
      v-if="summaryNote"
      class="text-xs text-muted"
    >
      {{ summaryNote }}
    </p>
  </div>
</template>
