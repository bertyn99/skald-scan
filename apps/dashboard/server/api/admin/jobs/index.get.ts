import { mangaSources, processedJobs, ProcessedJobStatus } from '@skald-scan/shared'
import { desc, eq, isNotNull } from 'drizzle-orm'
import { defineEventHandler, getQuery } from 'h3'

import {
  jobQueueLabel,
  jobTypeLabel,
  parseJobMetadata,
  summarizeJobs,
  type JobQueue,
  type JobStatus
} from '../../../utils/parse-job-metadata'
import { requireAdminRole, useDrizzle } from '../../../utils/storage'

const SUMMARY_SAMPLE_LIMIT = 500
const JOB_LIST_LIMIT = 100
// Cap the syncErrors subquery so a wave of upstream failures cannot make the
// admin jobs panel OOM the Worker.
const SYNC_ERRORS_LIMIT = 200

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
  requireAdminRole(event)

  const db = useDrizzle(event)
  const query = getQuery(event)
  const statusFilter = typeof query.status === 'string' ? query.status : undefined
  const queueFilter = typeof query.queue === 'string' ? query.queue : undefined

  let jobsQuery = db.select({
    jobId: processedJobs.jobId,
    status: processedJobs.status,
    metadata: processedJobs.metadata,
    processedAt: processedJobs.processedAt,
    claimedAt: processedJobs.claimedAt
  })
    .from(processedJobs)
    .$dynamic()

  if (isJobStatus(statusFilter)) {
    jobsQuery = jobsQuery.where(eq(processedJobs.status, toProcessedJobStatus(statusFilter)))
  }

  const jobs = await jobsQuery
    .orderBy(desc(processedJobs.processedAt))
    .limit(JOB_LIST_LIMIT)
    .all()

  const summarySample = await db.select({
    status: processedJobs.status,
    metadata: processedJobs.metadata
  })
    .from(processedJobs)
    .orderBy(desc(processedJobs.processedAt))
    .limit(SUMMARY_SAMPLE_LIMIT)
    .all()

  const syncErrorRows = await db.select({
    mangaId: mangaSources.mangaId,
    lastError: mangaSources.lastError,
    syncStatus: mangaSources.syncStatus,
    sourceId: mangaSources.sourceId
  })
    .from(mangaSources)
    .where(isNotNull(mangaSources.lastError))
    .orderBy(desc(mangaSources.lastSyncedAt))
    .limit(SYNC_ERRORS_LIMIT)
    .all()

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
