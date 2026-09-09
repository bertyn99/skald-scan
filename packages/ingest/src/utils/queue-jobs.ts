import { processedJobs, ProcessedJobStatus } from '@skald-scan/shared'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { formatJobError } from './format-job-error.ts'
import { buildJobClaimMetadata, parseJobMetadata, type ParsedJobMetadata } from './parse-job-metadata.ts'
import { type D1Binding, useDrizzle } from './drizzle.ts'
import type { SyncQueueMessage } from './storage.ts'

export { getPrimarySourceRow } from '../queries/sources.ts'

export type ProcessedJobStatusValue = `${ProcessedJobStatus}`

// Reclaim stuck processing rows after this threshold (15 min).
// Workers evicted mid-handler (CPU limit, OOM, deploy) leave rows stuck at 'processing'.
export const STUCK_JOB_CUTOFF_MS = 15 * 60 * 1000
const STUCK_CUTOFF_MS = STUCK_JOB_CUTOFF_MS

/** Processing with no job row may still have a queued message. Count it as in-flight until this grace expires. */
export const QUEUE_PENDING_GRACE_MS = STUCK_JOB_CUTOFF_MS * 2

export function isJobClaimStale(
  claimedAt: Date | number | null | undefined,
  now = Date.now()
): boolean {
  if (claimedAt == null) return true
  const ms = claimedAt instanceof Date ? claimedAt.getTime() : Number(claimedAt)
  if (!Number.isFinite(ms)) return true
  return now - ms >= STUCK_JOB_CUTOFF_MS
}

/**
 * Find download/extract jobs whose metadata references this chapter.
 * Used by sync-range cancel and stuck-chapter reclaim.
 */
export async function findJobsForChapter(
  database: D1Binding,
  chapterId: string,
  statuses: ProcessedJobStatus[] = [
    ProcessedJobStatus.Processing,
    ProcessedJobStatus.Failed,
    ProcessedJobStatus.Cancelled
  ]
): Promise<Array<{
  jobId: string
  claimedAt: Date | number | null
  processedAt: Date | number | null
  type: string
  status: ProcessedJobStatusValue
  retryReason?: string
  retryAfterSeconds?: number
}>> {
  const db = useDrizzle(database)
  const rows = await db.select({
    jobId: processedJobs.jobId,
    claimedAt: processedJobs.claimedAt,
    metadata: processedJobs.metadata,
    status: processedJobs.status,
    processedAt: processedJobs.processedAt
  })
    .from(processedJobs)
    .where(and(
      inArray(processedJobs.status, statuses),
      eq(processedJobs.chapterId, chapterId)
    ))
    .orderBy(desc(processedJobs.claimedAt))
    .all()

  const matches: Array<{
    jobId: string
    claimedAt: Date | number | null
    processedAt: Date | number | null
    type: string
    status: ProcessedJobStatusValue
    retryReason?: string
    retryAfterSeconds?: number
  }> = []

  for (const row of rows) {
    // Status is already constrained by the SQL `inArray` filter. Mocks (and some
    // D1 drivers) may omit the mapped `status` field — don't drop those rows.
    const status: ProcessedJobStatusValue
      = row.status === ProcessedJobStatus.Failed
        || row.status === ProcessedJobStatus.Completed
        || row.status === ProcessedJobStatus.Cancelled
        ? row.status
        : ProcessedJobStatus.Processing
    const parsed = parseJobMetadata(row.metadata, status)
    if (parsed.chapterId !== chapterId) continue
    matches.push({
      jobId: row.jobId,
      claimedAt: row.claimedAt ?? null,
      processedAt: row.processedAt ?? null,
      type: parsed.type,
      status,
      ...(parsed.retryReason ? { retryReason: parsed.retryReason } : {}),
      ...(parsed.retryAfterSeconds != null ? { retryAfterSeconds: parsed.retryAfterSeconds } : {})
    })
  }
  return matches
}

/**
 * Find active download-pages jobs whose metadata references this chapter.
 * Used by sync-range to cancel stale/incomplete work before source takeover.
 */
export async function findProcessingJobsForChapter(
  database: D1Binding,
  chapterId: string
): Promise<Array<{ jobId: string, claimedAt: Date | number | null, type: string }>> {
  const jobs = await findJobsForChapter(database, chapterId, [ProcessedJobStatus.Processing])
  return jobs.map(({ jobId, claimedAt, type }) => ({ jobId, claimedAt, type }))
}

export type JobClaimContext = {
  type: SyncQueueMessage['type']
  mangaId?: string
  chapterId?: string
}

/**
 * Atomic queue-job claim. Returns true when this caller is allowed to process
 * the job, false otherwise. Handles four cases in one statement:
 *
 *   1. Job has never been seen  -> INSERT succeeds, claim granted.
 *   2. Job previously failed     -> UPDATE back to 'processing', claim granted
 *      (so queue retries actually re-run the work instead of no-opping).
 *   3. Job is 'processing' but claimed > STUCK_CUTOFF_MS (15 min) ago
 *      -> UPDATE back to 'processing', claim granted (reclaims rows from
 *      Workers that were evicted mid-handler).
 *   4. Job is 'processing' (recent), 'completed', or 'cancelled' -> claim denied
 *      (protects against concurrent redeliveries, double-processing, and
 *      intentional cancels — cancelled is not retried).
 *
 * Used by import-manga.ts, sync-chapters.ts, download-pages.ts, extract-zip.ts.
 */
export const claimQueueJob = async (
  database: D1Binding,
  jobId: string,
  context?: JobClaimContext
): Promise<boolean> => {
  // processed_jobs schema requires processed_at + claimed_at + status (NOT NULL).
  // Bind all three params; the UPSERT's WHERE clause gates reclaim to failed
  // rows and stuck processing rows (STUCK_CUTOFF_MS). Cancelled is terminal.
  const now = Date.now()
  const cutoff = now - STUCK_CUTOFF_MS
  const claimMetadata = context ? buildJobClaimMetadata(context) : null
  const db = useDrizzle(database)
  const chapterId = context?.chapterId ?? null
  const rows = await db.values(sql`
    INSERT INTO processed_jobs (job_id, processed_at, claimed_at, status, metadata, chapter_id)
    VALUES (${jobId}, ${now}, ${now}, 'processing', ${claimMetadata}, ${chapterId})
    ON CONFLICT (job_id) DO UPDATE
      SET processed_at = ${now},
          claimed_at = ${now},
          status = 'processing',
          metadata = ${claimMetadata},
          chapter_id = ${chapterId}
      WHERE processed_jobs.status = 'failed'
         OR (processed_jobs.status = 'processing' AND processed_jobs.claimed_at < ${cutoff})
    RETURNING job_id
  `)

  return rows[0]?.[0] === jobId
}

/**
 * Marks a queue job as completed with optional metadata.
 *
 * Used by import-manga.ts, sync-chapters.ts, download-pages.ts (migrate when safe).
 */
async function readJobMetadata(
  database: D1Binding,
  jobId: string
): Promise<Record<string, unknown>> {
  const db = useDrizzle(database)
  const row = await db.select({ metadata: processedJobs.metadata })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()

  if (!row?.metadata) {
    return {}
  }

  try {
    return JSON.parse(row.metadata) as Record<string, unknown>
  } catch {
    return {}
  }
}

export const completeQueueJob = async (
  database: D1Binding,
  jobId: string,
  metadata?: Record<string, unknown>
): Promise<void> => {
  const db = useDrizzle(database)
  const existing = await readJobMetadata(database, jobId)
  const merged = metadata ? { ...existing, ...metadata } : existing

  await db.update(processedJobs)
    .set({
      status: ProcessedJobStatus.Completed,
      metadata: Object.keys(merged).length > 0 ? JSON.stringify(merged) : null
    })
    .where(eq(processedJobs.jobId, jobId))
}

/**
 * Marks a queue job as failed, recording the error in metadata.
 *
 * Used by import-manga.ts, sync-chapters.ts, download-pages.ts (migrate when safe).
 */
export const failQueueJob = async (
  database: D1Binding,
  jobId: string,
  error: unknown,
  extraMetadata?: Record<string, unknown>
): Promise<void> => {
  const db = useDrizzle(database)
  const existing = await readJobMetadata(database, jobId)
  await db.update(processedJobs)
    .set({
      status: ProcessedJobStatus.Failed,
      processedAt: new Date(),
      metadata: JSON.stringify({
        ...existing,
        error: formatJobError(error),
        ...extraMetadata
      })
    })
    .where(eq(processedJobs.jobId, jobId))
}

export type CancelQueueJobResult
  = | { ok: true, metadata: ParsedJobMetadata }
    | { ok: false, reason: 'not_found' | 'not_processing' }

/**
 * Mark a stuck `processing` job as cancelled so workers stop treating it as active.
 * Does not reset related manga/chapter rows — callers handle that separately.
 * Cancelled is terminal: claimQueueJob will not auto-retry it.
 */
export const cancelQueueJob = async (
  database: D1Binding,
  jobId: string,
  reason = 'Cancelled by admin'
): Promise<CancelQueueJobResult> => {
  const db = useDrizzle(database)
  const row = await db.select({
    status: processedJobs.status,
    metadata: processedJobs.metadata
  })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()

  if (!row) {
    return { ok: false, reason: 'not_found' }
  }
  if (row.status !== ProcessedJobStatus.Processing) {
    return { ok: false, reason: 'not_processing' }
  }

  const metadata = parseJobMetadata(row.metadata, ProcessedJobStatus.Processing)
  let existing: Record<string, unknown> = {}
  if (row.metadata) {
    try {
      existing = JSON.parse(row.metadata) as Record<string, unknown>
    } catch {
      existing = {}
    }
  }
  await db.update(processedJobs)
    .set({
      status: ProcessedJobStatus.Cancelled,
      metadata: JSON.stringify({
        ...existing,
        error: reason
      })
    })
    .where(eq(processedJobs.jobId, jobId))

  return { ok: true, metadata }
}
