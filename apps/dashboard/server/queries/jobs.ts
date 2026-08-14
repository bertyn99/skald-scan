import {
  mangaSources,
  processedJobs,
  type ProcessedJobStatus
} from '@skald-scan/shared'
import { desc, eq, isNotNull } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

type ProcessedJobRow = typeof processedJobs.$inferSelect

export type ProcessedJobListRow = Pick<
  ProcessedJobRow,
  'jobId' | 'status' | 'metadata' | 'processedAt' | 'claimedAt'
>

export type ProcessedJobSummaryRow = Pick<ProcessedJobRow, 'status' | 'metadata'>

export type SyncErrorRow = Pick<
  typeof mangaSources.$inferSelect,
  'mangaId' | 'lastError' | 'syncStatus' | 'sourceId'
>

export type FallbackJobRow = Pick<ProcessedJobRow, 'status' | 'metadata'>

export type ProcessedJobDetailRow = Pick<
  ProcessedJobRow,
  'jobId' | 'status' | 'metadata' | 'processedAt' | 'claimedAt'
>

const SUMMARY_SAMPLE_LIMIT = 500
const JOB_LIST_LIMIT = 100
const SYNC_ERRORS_LIMIT = 200

export async function listProcessedJobs(
  db: DrizzleD1Database,
  status?: ProcessedJobStatus
): Promise<ProcessedJobListRow[]> {
  let jobsQuery = db.select({
    jobId: processedJobs.jobId,
    status: processedJobs.status,
    metadata: processedJobs.metadata,
    processedAt: processedJobs.processedAt,
    claimedAt: processedJobs.claimedAt
  })
    .from(processedJobs)
    .$dynamic()

  if (status) {
    jobsQuery = jobsQuery.where(eq(processedJobs.status, status))
  }

  return jobsQuery
    .orderBy(desc(processedJobs.processedAt))
    .limit(JOB_LIST_LIMIT)
    .all()
}

export async function listJobSummarySample(
  db: DrizzleD1Database
): Promise<ProcessedJobSummaryRow[]> {
  return db.select({
    status: processedJobs.status,
    metadata: processedJobs.metadata
  })
    .from(processedJobs)
    .orderBy(desc(processedJobs.processedAt))
    .limit(SUMMARY_SAMPLE_LIMIT)
    .all()
}

export async function listSyncErrorRows(
  db: DrizzleD1Database
): Promise<SyncErrorRow[]> {
  return db.select({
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
}

export async function findProcessedJobById(
  db: DrizzleD1Database,
  jobId: string
): Promise<FallbackJobRow | null> {
  const row = await db.select({
    status: processedJobs.status,
    metadata: processedJobs.metadata
  })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()
  return row ?? null
}

export async function findProcessedJobDetail(
  db: DrizzleD1Database,
  jobId: string
): Promise<ProcessedJobDetailRow | null> {
  const row = await db.select({
    jobId: processedJobs.jobId,
    status: processedJobs.status,
    metadata: processedJobs.metadata,
    processedAt: processedJobs.processedAt,
    claimedAt: processedJobs.claimedAt
  })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()
  return row ?? null
}

export async function findProcessedJobStatus(
  db: DrizzleD1Database,
  jobId: string
): Promise<Pick<ProcessedJobRow, 'jobId' | 'status' | 'metadata'> | null> {
  const row = await db.select({
    jobId: processedJobs.jobId,
    status: processedJobs.status,
    metadata: processedJobs.metadata
  })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()
  return row ?? null
}
