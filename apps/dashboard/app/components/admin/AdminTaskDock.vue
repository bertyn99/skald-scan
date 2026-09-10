<template>
  <span hidden />
</template>

<script setup lang="ts">
import { h } from 'vue'
import AdminRangeSyncToastBody from '~/components/admin/AdminRangeSyncToastBody.vue'
import {
  rangeSyncTaskSummary,
  type RangeSyncTask
} from '~/utils/admin-task-dock'

const toast = useToast()
const { tasks, dismiss } = useAdminTaskDock()

const published = new Map<string, boolean>()

watch(tasks, (list) => {
  const ids = new Set(list.map(task => task.id))
  for (const task of list) {
    const settled = published.get(task.id)
    if (settled === undefined) {
      toast.add({
        'id': task.id,
        ...toastChrome(task),
        'description': () => h(AdminRangeSyncToastBody, { taskId: task.id }),
        'onUpdate:open': (open: boolean) => {
          if (!open) dismiss(task.id)
        }
      })
      published.set(task.id, task.settled)
      continue
    }
    if (settled !== task.settled) {
      toast.update(task.id, toastChrome(task))
      published.set(task.id, task.settled)
    }
  }
  for (const id of [...published.keys()]) {
    if (ids.has(id)) continue
    toast.remove(id)
    published.delete(id)
  }
}, { deep: true, immediate: true })

function toastChrome(task: RangeSyncTask) {
  const summary = rangeSyncTaskSummary(task)
  const failed = task.phase === 'failed' || (task.settled && summary.failed > 0)

  return {
    title: task.title,
    icon: task.settled
      ? (failed ? 'i-lucide-triangle-alert' : 'i-lucide-circle-check')
      : 'i-lucide-refresh-cw',
    color: (task.settled ? (failed ? 'warning' : 'success') : 'primary') as 'warning' | 'success' | 'primary',
    duration: 0,
    progress: false,
    type: 'background' as const,
    close: true,
    ui: task.settled ? undefined : { icon: 'animate-spin' }
  }
}
</script>
