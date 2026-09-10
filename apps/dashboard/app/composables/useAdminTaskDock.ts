import type { SyncRangeResult } from '~/utils/manga-ops'
import {
  RANGE_SYNC_STEP_MS,
  RANGE_SYNC_STEPS,
  type RangeSyncTask
} from '~/utils/admin-task-dock'

export {
  rangeSyncTaskSummary,
  type RangeSyncTask,
  type RangeSyncTaskChapter
} from '~/utils/admin-task-dock'

const lastQueueingStep = RANGE_SYNC_STEPS.length - 2

export function useAdminTaskDock() {
  const tasks = useState<RangeSyncTask[]>('admin-task-dock', () => [])
  const stepTimers = new Map<string, ReturnType<typeof setInterval>>()

  function beginRangeSync(input: {
    mangaId: string
    title: string
    sourceId: string
    fromChapter: number
    toChapter: number
  }) {
    const id = crypto.randomUUID()
    tasks.value = [
      ...tasks.value,
      {
        id,
        kind: 'range-sync',
        mangaId: input.mangaId,
        title: input.title,
        sourceId: input.sourceId,
        fromChapter: input.fromChapter,
        toChapter: input.toChapter,
        phase: 'submitting',
        step: 0,
        queued: 0,
        admitted: 0,
        skipped: [],
        chapters: [],
        settled: false
      }
    ]
    stepTimers.set(id, setInterval(() => {
      tasks.value = tasks.value.map((task) => {
        if (task.id !== id || task.phase !== 'submitting') return task
        if (task.step >= lastQueueingStep) return task
        return { ...task, step: task.step + 1 }
      })
    }, RANGE_SYNC_STEP_MS))
    return id
  }

  function stopStepTimer(taskId: string) {
    const timer = stepTimers.get(taskId)
    if (timer) clearInterval(timer)
    stepTimers.delete(taskId)
  }

  function completeRangeSync(taskId: string, result: SyncRangeResult) {
    stopStepTimer(taskId)
    tasks.value = tasks.value.map((task) => {
      if (task.id !== taskId) return task
      return {
        ...task,
        phase: 'complete',
        step: RANGE_SYNC_STEPS.length - 1,
        queued: result.queued,
        admitted: result.admitted,
        skipped: result.skipped,
        chapters: result.chapters.map(ch => ({
          id: ch.id,
          chapterNumber: ch.chapterNumber,
          error: ch.error
        })),
        settled: true
      }
    })
  }

  function failRangeSync(taskId: string, error: string) {
    stopStepTimer(taskId)
    tasks.value = tasks.value.map((task) => {
      if (task.id !== taskId) return task
      return {
        ...task,
        phase: 'failed',
        error,
        settled: true
      }
    })
  }

  function dismiss(taskId: string) {
    stopStepTimer(taskId)
    tasks.value = tasks.value.filter(task => task.id !== taskId)
  }

  return {
    tasks,
    beginRangeSync,
    completeRangeSync,
    failRangeSync,
    dismiss
  }
}
