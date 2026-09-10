export const RANGE_SYNC_STEP_MS = 450

export const RANGE_SYNC_STEPS = [
  'Submitting',
  'Matching range',
  'Resetting to pending',
  'Queued'
] as const

export type RangeSyncPhase = 'submitting' | 'complete' | 'failed'

export type RangeSyncTaskChapter = {
  id: string
  chapterNumber: number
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
  phase: RangeSyncPhase
  step: number
  queued: number
  admitted: number
  skipped: Array<{ chapterNumber: number, reason: string }>
  chapters: RangeSyncTaskChapter[]
  error?: string
  settled: boolean
}

export function rangeSyncStepIndex(task: RangeSyncTask) {
  switch (task.phase) {
    case 'complete':
      return RANGE_SYNC_STEPS.length
    case 'failed':
      return RANGE_SYNC_STEPS.length
    case 'submitting':
      return Math.min(task.step + 1, RANGE_SYNC_STEPS.length - 1)
    default: {
      const _never: never = task.phase
      return _never
    }
  }
}

export function rangeSyncTaskSummary(task: RangeSyncTask) {
  const queued = task.queued
  const skipped = task.skipped.length
  const failed = task.chapters.filter(ch => Boolean(ch.error)).length
    + (task.phase === 'failed' ? 1 : 0)
  const total = queued + skipped + task.chapters.filter(ch => Boolean(ch.error)).length
  const percent = Math.round(
    (rangeSyncStepIndex(task) / RANGE_SYNC_STEPS.length) * 100
  )

  return {
    queued,
    skipped,
    failed,
    total,
    percent
  }
}

export function rangeSyncSummaryLine(task: RangeSyncTask) {
  const summary = rangeSyncTaskSummary(task)
  switch (task.phase) {
    case 'submitting': {
      const label = RANGE_SYNC_STEPS[Math.min(task.step, RANGE_SYNC_STEPS.length - 2)]
      return `${label} · chapters ${task.fromChapter}–${task.toChapter}`
    }
    case 'failed':
      return task.error || 'Range sync failed'
    case 'complete':
      if (summary.failed > 0) {
        return `${summary.queued} queued · ${summary.failed} failed · ${summary.skipped} skipped`
      }
      return `${summary.queued} queued for re-download · ${summary.skipped} skipped`
    default: {
      const _never: never = task.phase
      return _never
    }
  }
}
