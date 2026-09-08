import { readJobFinish, type JobFinishTone } from '@skald-scan/shared'
import { isDownloadQueueMessage } from './queue-routing.ts'
import { parseJobErrorFromMetadata } from './format-job-error.ts'
import type { SyncQueueMessage } from './storage.ts'

export type JobQueue = 'control' | 'download'
export type JobStatus = 'processing' | 'completed' | 'failed' | 'cancelled'
export type JobType = SyncQueueMessage['type'] | 'unknown'

export type ParsedJobMetadata = {
  type: JobType
  queue: JobQueue
  mangaId?: string
  chapterId?: string
  error?: string
  detail?: string
  resultTone?: JobFinishTone
  pagesListed?: number
  pagesStored?: number
  retryReason?: string
  retryAfterSeconds?: number
}

const JOB_TYPE_LABELS: Record<SyncQueueMessage['type'], string> = {
  'import-manga': 'Import manga',
  'sync-chapters': 'Sync chapters',
  'download-pages': 'Download pages',
  'extract-zip': 'Extract ZIP',
  'resolve-fallback': 'Fallback discovery',
  'backfill-taxonomy': 'Backfill taxonomy',
  'refresh-source-seed': 'Refresh source seed',
  'recompute-manga-scores': 'Recompute scores'
}

const QUEUE_LABELS: Record<JobQueue, string> = {
  control: 'Control',
  download: 'Download'
}

export function jobTypeLabel(type: JobType): string {
  if (type === 'unknown') {
    return 'Unknown'
  }
  return JOB_TYPE_LABELS[type]
}

export function jobQueueLabel(queue: JobQueue): string {
  return QUEUE_LABELS[queue]
}

function queueForType(type: JobType): JobQueue {
  if (type === 'unknown') {
    return 'control'
  }
  return isDownloadQueueMessage({ type } as SyncQueueMessage) ? 'download' : 'control'
}

function inferJobType(parsed: Record<string, unknown>): JobType {
  if (typeof parsed.type === 'string') {
    return parsed.type as JobType
  }
  if (parsed.sourcesDiscovered !== undefined) {
    return 'resolve-fallback'
  }
  if (parsed.newChapters !== undefined) {
    return 'sync-chapters'
  }
  if (parsed.pagesCount !== undefined || parsed.pagesListed !== undefined) {
    return 'download-pages'
  }
  if (typeof parsed.mangaId === 'string' && parsed.error === undefined) {
    return 'import-manga'
  }
  return 'unknown'
}

function applyFinish(
  result: ParsedJobMetadata,
  parsed: Record<string, unknown>,
  status: JobStatus
): ParsedJobMetadata {
  const finish = readJobFinish(parsed, status)
  if (finish.summary) {
    result.detail = finish.summary
  }
  if (finish.tone !== 'none') {
    result.resultTone = finish.tone
  }
  if (finish.pagesListed != null) {
    result.pagesListed = finish.pagesListed
  }
  if (finish.pagesStored != null) {
    result.pagesStored = finish.pagesStored
  }
  return result
}

export function parseJobMetadata(
  metadata: string | null,
  status: JobStatus
): ParsedJobMetadata {
  if (!metadata) {
    return {
      type: 'unknown',
      queue: 'control'
    }
  }

  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>
    const type = inferJobType(parsed)
    const queue = parsed.sourceQueue === 'download' || parsed.queue === 'download'
      ? 'download'
      : parsed.sourceQueue === 'control' || parsed.queue === 'control'
        ? 'control'
        : queueForType(type)

    const result: ParsedJobMetadata = {
      type,
      queue,
      ...(typeof parsed.mangaId === 'string' ? { mangaId: parsed.mangaId } : {}),
      ...(typeof parsed.chapterId === 'string' ? { chapterId: parsed.chapterId } : {}),
      ...(typeof parsed.retryReason === 'string' ? { retryReason: parsed.retryReason } : {}),
      ...(typeof parsed.retryAfterSeconds === 'number' && Number.isFinite(parsed.retryAfterSeconds)
        ? { retryAfterSeconds: parsed.retryAfterSeconds }
        : {})
    }

    applyFinish(result, parsed, status)

    if (status === 'failed' || status === 'cancelled') {
      const error = parseJobErrorFromMetadata(metadata)
      if (error) {
        result.error = error
      }
    }

    return result
  } catch {
    return {
      type: 'unknown',
      queue: 'control',
      ...(status === 'failed' || status === 'cancelled' ? { error: metadata } : {})
    }
  }
}

export function buildJobClaimMetadata(context: {
  type: SyncQueueMessage['type']
  mangaId?: string
  chapterId?: string
}): string {
  return JSON.stringify({
    type: context.type,
    queue: queueForType(context.type),
    ...(context.mangaId ? { mangaId: context.mangaId } : {}),
    ...(context.chapterId ? { chapterId: context.chapterId } : {})
  })
}

export type JobSummaryCounts = Record<JobQueue, Record<JobStatus, number>>

export function emptyJobSummary(): JobSummaryCounts {
  return {
    control: { processing: 0, completed: 0, failed: 0, cancelled: 0 },
    download: { processing: 0, completed: 0, failed: 0, cancelled: 0 }
  }
}

export function summarizeJobs(
  jobs: Array<{ status: JobStatus, metadata: string | null }>
): JobSummaryCounts {
  const summary = emptyJobSummary()

  for (const job of jobs) {
    const parsed = parseJobMetadata(job.metadata, job.status)
    summary[parsed.queue][job.status] += 1
  }

  return summary
}
