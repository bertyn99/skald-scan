<template>
  <div
    v-if="tasks.length > 0"
    class="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-end px-4"
  >
    <div class="pointer-events-auto flex w-full max-w-md flex-col gap-2">
      <UCard
        v-for="task in tasks"
        :key="task.id"
        variant="subtle"
        :ui="{ body: 'p-3 sm:p-3' }"
      >
        <div class="flex items-start gap-2">
          <UIcon
            :name="task.settled ? settleIcon(task) : 'i-lucide-loader-circle'"
            class="mt-0.5 size-4 shrink-0"
            :class="task.settled ? settleClass(task) : 'animate-spin text-primary'"
          />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-highlighted truncate">
              {{ task.title }}
            </p>
            <p class="text-xs text-muted">
              {{ summaryLine(task) }}
            </p>
            <UProgress
              :model-value="rangeSyncTaskSummary(task).percent"
              size="xs"
              class="mt-2"
              :color="task.settled && rangeSyncTaskSummary(task).failed > 0 ? 'warning' : 'primary'"
            />
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <UButton
              :icon="task.expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-up'"
              color="neutral"
              variant="ghost"
              size="xs"
              square
              :aria-label="task.expanded ? 'Collapse details' : 'Expand details'"
              @click="toggleExpanded(task.id)"
            />
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="xs"
              square
              aria-label="Dismiss"
              @click="dismiss(task.id)"
            />
          </div>
        </div>

        <div
          v-if="task.expanded"
          class="mt-3 max-h-56 space-y-1 overflow-y-auto border-t border-default pt-2"
        >
          <div
            v-for="chapter in sortedChapters(task)"
            :key="chapter.id"
            class="flex items-center justify-between gap-2 text-xs"
          >
            <span class="text-toned">Ch. {{ chapter.chapterNumber }}</span>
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
            <span class="text-toned">Ch. {{ skip.chapterNumber }}</span>
            <span class="text-right text-muted">{{ skip.reason }}</span>
          </div>
          <p
            v-if="task.chapters.length === 0 && task.skipped.length === 0"
            class="text-xs text-muted"
          >
            Nothing was queued.
          </p>
        </div>
      </UCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChapterStatus } from '@skald-scan/shared'
import {
  RANGE_SYNC_POLL_MS,
  rangeSyncTaskSummary,
  type RangeSyncTask
} from '~/utils/admin-task-dock'

const { tasks, dismiss, toggleExpanded, refreshOpenTasks } = useAdminTaskDock()

const hasOpenTasks = computed(() => tasks.value.some(task => !task.settled))

let timer: ReturnType<typeof setInterval> | undefined

watch(hasOpenTasks, (open) => {
  if (open && !timer) {
    timer = setInterval(() => {
      void refreshOpenTasks()
    }, RANGE_SYNC_POLL_MS)
    void refreshOpenTasks()
    return
  }
  if (!open && timer) {
    clearInterval(timer)
    timer = undefined
  }
}, { immediate: true })

onUnmounted(() => {
  if (timer) clearInterval(timer)
})

function sortedChapters(task: RangeSyncTask) {
  return [...task.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
}

function summaryLine(task: RangeSyncTask) {
  const summary = rangeSyncTaskSummary(task)
  if (task.settled) {
    if (summary.failed > 0) {
      return `${summary.available} available, ${summary.failed} unavailable · ${summary.skipped} skipped`
    }
    return `${summary.available} available · ${summary.skipped} skipped`
  }
  return `${summary.available}/${summary.total} available · ${summary.processing} downloading · ${summary.pending} waiting`
}

function settleIcon(task: RangeSyncTask) {
  return rangeSyncTaskSummary(task).failed > 0
    ? 'i-lucide-triangle-alert'
    : 'i-lucide-check-circle'
}

function settleClass(task: RangeSyncTask) {
  return rangeSyncTaskSummary(task).failed > 0 ? 'text-warning' : 'text-success'
}

function statusColor(status: string) {
  switch (status) {
    case ChapterStatus.Available:
      return 'success' as const
    case ChapterStatus.Processing:
      return 'info' as const
    case ChapterStatus.Pending:
      return 'warning' as const
    case ChapterStatus.Unavailable:
      return 'error' as const
    default:
      return 'neutral' as const
  }
}
</script>
