import { ProcessedJobStatus, type JobFinishTone } from '@skald-scan/shared'
import { defineEventHandler, getQuery } from 'h3'

import {
  listJobSummarySample,
  listProcessedJobs,
  listSyncErrorRows
} from '../../../queries/jobs'
import {
  jobQueueLabel,
  jobTypeLabel,
  parseJobMetadata,
  summarizeJobs,
  type JobQueue,
  type JobStatus
} from '../../../utils/parse-job-metadata'
import { requireAdminRole, useDrizzle } from '../../../utils/storage'

function toResultTone(
  tone: JobFinishTone | undefined
): 'stored' | 'empty' | 'skipped' | 'partial' | 'unrecorded' | null {
  switch (tone) {
    case 'stored':
    case 'empty':
    case 'skipped':
    case 'partial':
    case 'unrecorded':
      return tone
    case 'none':
    case undefined:
      return null
    default: {
      const _exhaustive: never = tone
      return _exhaustive
    }
  }
}

function isJobQueue(value: string | undefined): value is JobQueue {
  return value === 'control' || value === 'download'
}

function isJobStatus(value: string | undefined): value is JobStatus {
  return value === 'failed'
    || value === 'completed'
    || value === 'processing'
    || value === 'cancelled'
}

function toProcessedJobStatus(status: JobStatus): ProcessedJobStatus {
  switch (status) {
    case 'processing':
      return ProcessedJobStatus.Processing
    case 'completed':
      return ProcessedJobStatus.Completed
    case 'failed':
      return ProcessedJobStatus.Failed
    case 'cancelled':
      return ProcessedJobStatus.Cancelled
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const db = useDrizzle(event)
  const query = getQuery(event)
  const statusFilter = typeof query.status === 'string' ? query.status : undefined
  const queueFilter = typeof query.queue === 'string' ? query.queue : undefined

  const [jobs, summarySample, syncErrorRows] = await Promise.all([
    listProcessedJobs(
      db,
      isJobStatus(statusFilter) ? toProcessedJobStatus(statusFilter) : undefined
    ),
    listJobSummarySample(db),
    listSyncErrorRows(db)
  ])

  const enrichedJobs = jobs.map((job) => {
    const status = job.status as JobStatus
    const parsed = parseJobMetadata(job.metadata, status)

    return {
      jobId: job.jobId,
      status,
      type: parsed.type,
      typeLabel: jobTypeLabel(parsed.type),
      queue: parsed.queue,
      queueLabel: jobQueueLabel(parsed.queue),
      mangaId: parsed.mangaId ?? null,
      chapterId: parsed.chapterId ?? null,
      detail: parsed.detail ?? null,
      resultTone: toResultTone(parsed.resultTone),
      pagesListed: parsed.pagesListed ?? null,
      pagesStored: parsed.pagesStored ?? null,
      error: parsed.error ?? null,
      processedAt: job.processedAt,
      claimedAt: job.claimedAt
    }
  })

  const filteredJobs = enrichedJobs.filter((job) => {
    if (isJobQueue(queueFilter) && job.queue !== queueFilter) {
      return false
    }
    return true
  })

  return {
    summary: summarizeJobs(summarySample.map(row => ({
      status: row.status as JobStatus,
      metadata: row.metadata
    }))),
    summarySampleSize: summarySample.length,
    jobs: filteredJobs,
    syncErrors: syncErrorRows.map(row => ({
      mangaId: row.mangaId,
      sourceId: row.sourceId,
      lastError: row.lastError,
      syncStatus: row.syncStatus
    }))
  }
})
