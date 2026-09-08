import type { JobQueue, JobResultTone, JobStatus } from '~/types/admin-jobs'

export function statusColor(status: JobStatus): 'warning' | 'success' | 'error' | 'neutral' {
  switch (status) {
    case 'processing':
      return 'warning'
    case 'completed':
      return 'success'
    case 'failed':
      return 'error'
    case 'cancelled':
      return 'neutral'
    default: {
      const unhandled: never = status
      throw new Error(`Unknown job status: ${unhandled}`)
    }
  }
}

export function resultToneColor(tone: JobResultTone | null): 'success' | 'warning' | 'error' | 'neutral' | undefined {
  switch (tone) {
    case 'stored':
      return 'success'
    case 'skipped':
    case 'unrecorded':
      return 'warning'
    case 'empty':
    case 'partial':
      return 'error'
    case null:
      return undefined
    default: {
      const unhandled: never = tone
      throw new Error(`Unknown job result tone: ${unhandled}`)
    }
  }
}

export function queueColor(queue: JobQueue): 'primary' | 'info' {
  return queue === 'control' ? 'primary' : 'info'
}

export function jobTypeIcon(type: string): string {
  switch (type) {
    case 'import-manga':
      return 'i-lucide-book-plus'
    case 'sync-chapters':
      return 'i-lucide-refresh-cw'
    case 'download-pages':
      return 'i-lucide-image-down'
    case 'extract-zip':
      return 'i-lucide-file-archive'
    case 'resolve-fallback':
      return 'i-lucide-search'
    default:
      return 'i-lucide-help-circle'
  }
}

export function shortId(value: string): string {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value
}

export function formatJobTimestamp(ts: number | null): string {
  if (!ts) {
    return '—'
  }
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export const QUEUE_FILTER_ITEMS = [
  { label: 'All queues', value: 'all' },
  { label: 'Control', value: 'control' },
  { label: 'Download', value: 'download' }
] as const

export const STATUS_FILTER_ITEMS = [
  { label: 'All statuses', value: 'all' },
  { label: 'Processing', value: 'processing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Failed', value: 'failed' },
  { label: 'Cancelled', value: 'cancelled' }
] as const
