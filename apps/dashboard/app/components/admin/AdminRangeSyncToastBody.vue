<template>
  <div v-if="task" class="space-y-2">
    <p>{{ rangeSyncSummaryLine(task) }}</p>
    <UProgress
      :model-value="summary.percent"
      size="xs"
      :color="task.settled && summary.failed > 0 ? 'warning' : 'primary'"
    />
    <UCollapsible v-model:open="open">
      <UButton
        :label="open ? 'Hide details' : 'Details'"
        color="neutral"
        variant="ghost"
        size="xs"
        :trailing-icon="open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
        class="-ms-2"
      />
      <template #content>
        <div class="max-h-40 space-y-1 overflow-y-auto pt-1">
          <div
            v-for="chapter in sortedChapters"
            :key="chapter.id"
            class="flex items-center justify-between gap-2 text-xs"
          >
            <span>Ch. {{ chapter.chapterNumber }}</span>
            <UBadge
              :color="statusColor(chapter.status)"
              variant="subtle"
              size="xs"
            >
              {{ chapter.status }}
            </UBadge>
          </div>
          <div
            v-for="skip in task.skipped"
            :key="`skip-${skip.chapterNumber}-${skip.reason}`"
            class="flex items-start justify-between gap-2 text-xs"
          >
            <span>Ch. {{ skip.chapterNumber }}</span>
            <span class="text-right text-muted">{{ skip.reason }}</span>
          </div>
          <p
            v-if="task.chapters.length === 0 && task.skipped.length === 0"
            class="text-xs text-muted"
          >
            Nothing was queued.
          </p>
        </div>
      </template>
    </UCollapsible>
  </div>
</template>

<script setup lang="ts">
import { ChapterStatus } from '@skald-scan/shared'
import {
  rangeSyncSummaryLine,
  rangeSyncTaskSummary
} from '~/utils/admin-task-dock'

const props = defineProps<{
  taskId: string
}>()

const { tasks } = useAdminTaskDock()
const open = ref(false)

const task = computed(() => tasks.value.find(item => item.id === props.taskId))

const summary = computed(() => {
  if (!task.value) return { percent: 0, failed: 0 }
  return rangeSyncTaskSummary(task.value)
})

const sortedChapters = computed(() => {
  if (!task.value) return []
  return [...task.value.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
})

function statusColor(status: string) {
  const value = status as ChapterStatus
  switch (value) {
    case ChapterStatus.Available:
      return 'success' as const
    case ChapterStatus.Processing:
      return 'info' as const
    case ChapterStatus.Pending:
      return 'warning' as const
    case ChapterStatus.Unavailable:
      return 'error' as const
    default: {
      const _never: never = value
      void _never
      return 'neutral' as const
    }
  }
}
</script>
