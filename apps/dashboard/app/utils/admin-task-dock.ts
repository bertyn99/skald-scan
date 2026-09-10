import { ChapterStatus } from '@skald-scan/shared'

export const RANGE_SYNC_POLL_MS = 2000

export type RangeSyncTaskChapter = {
  id: string
  chapterNumber: number
  status: string
  pagesCount: number | null
  error?: string
}

export type RangeSyncTask = {
  id: string
  kind: 'range-sync'
  mangaId: string
  title: string
  sourceId: string
  fromChapter: number
  toChapter: number
  queued: number
  admitted: number
  skipped: Array<{ chapterNumber: number, reason: string }>
  chapters: RangeSyncTaskChapter[]
  settled: boolean
}

export function rangeSyncTaskSummary(task: RangeSyncTask) {
  const available = task.chapters.filter(ch => ch.status === ChapterStatus.Available).length
  const processing = task.chapters.filter(ch => ch.status === ChapterStatus.Processing).length
  const pending = task.chapters.filter(ch => ch.status === ChapterStatus.Pending).length
  const unavailable = task.chapters.filter(ch => ch.status === ChapterStatus.Unavailable).length
  const failed = task.chapters.filter(ch => Boolean(ch.error) || ch.status === ChapterStatus.Unavailable).length
  const total = task.chapters.length
  const done = total === 0 ? 1 : (available + unavailable) / total

  return {
    available,
    processing,
    pending,
    unavailable,
    failed,
    skipped: task.skipped.length,
    total,
    percent: Math.round(done * 100)
  }
}

export function rangeSyncSummaryLine(task: RangeSyncTask) {
  const summary = rangeSyncTaskSummary(task)
  if (task.settled) {
    if (summary.failed > 0) {
      return `${summary.available} available, ${summary.failed} unavailable · ${summary.skipped} skipped`
    }
    return `${summary.available} available · ${summary.skipped} skipped`
  }
  return `${summary.available}/${summary.total} available · ${summary.processing} downloading · ${summary.pending} waiting`
}
