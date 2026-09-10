import { ChapterStatus, isChapterAwaitingPages } from '@skald-scan/shared'
import type { ChapterProgressItem, SyncRangeResult } from '~/utils/manga-ops'
import type { RangeSyncTask } from '~/utils/admin-task-dock'

export {
  RANGE_SYNC_POLL_MS,
  rangeSyncTaskSummary,
  type RangeSyncTask,
  type RangeSyncTaskChapter
} from '~/utils/admin-task-dock'

export function useAdminTaskDock() {
  const tasks = useState<RangeSyncTask[]>('admin-task-dock', () => [])
  const mangaOps = useMangaOps()

  function trackRangeSync(input: {
    mangaId: string
    title: string
    sourceId: string
    fromChapter: number
    toChapter: number
    result: SyncRangeResult
  }) {
    const accepted = input.result.chapters.filter(ch => !ch.error)
    tasks.value = [
      ...tasks.value,
      {
        id: crypto.randomUUID(),
        kind: 'range-sync',
        mangaId: input.mangaId,
        title: input.title,
        sourceId: input.sourceId,
        fromChapter: input.fromChapter,
        toChapter: input.toChapter,
        queued: input.result.queued,
        admitted: input.result.admitted,
        skipped: input.result.skipped,
        chapters: accepted.map(ch => ({
          id: ch.id,
          chapterNumber: ch.chapterNumber,
          status: ChapterStatus.Pending,
          pagesCount: 0,
          error: ch.error
        })),
        expanded: false,
        settled: accepted.length === 0
      }
    ]
  }

  function dismiss(taskId: string) {
    tasks.value = tasks.value.filter(task => task.id !== taskId)
  }

  function toggleExpanded(taskId: string) {
    tasks.value = tasks.value.map((task) => {
      if (task.id !== taskId) return task
      return { ...task, expanded: !task.expanded }
    })
  }

  async function refreshOpenTasks() {
    const open = tasks.value.filter(task => !task.settled && task.chapters.length > 0)
    if (open.length === 0) return

    const updates = await Promise.all(open.map(async (task) => {
      try {
        const { items } = await mangaOps.getChapterProgress(
          task.mangaId,
          task.chapters.map(ch => ch.id)
        )
        const byId = new Map(items.map(item => [item.id, item]))
        const chapters = task.chapters.map((ch) => {
          const next = byId.get(ch.id) as ChapterProgressItem | undefined
          if (!next) return ch
          return {
            ...ch,
            status: next.status,
            pagesCount: next.pagesCount
          }
        })
        const settled = chapters.every(ch => !isChapterAwaitingPages(ch.status))
        return { id: task.id, chapters, settled }
      } catch {
        return { id: task.id, chapters: task.chapters, settled: task.settled }
      }
    }))

    const byTask = new Map(updates.map(row => [row.id, row]))
    tasks.value = tasks.value.map((task) => {
      const next = byTask.get(task.id)
      if (!next) return task
      return { ...task, chapters: next.chapters, settled: next.settled }
    })
  }

  return {
    tasks,
    trackRangeSync,
    dismiss,
    toggleExpanded,
    refreshOpenTasks
  }
}
