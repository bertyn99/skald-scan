import { mangaSources, processedJobs } from '@skald-scan/shared'
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm'
import { formatJobError } from './format-job-error'
import { buildJobClaimMetadata } from './parse-job-metadata'
import { type D1Binding, useDrizzle } from './drizzle'
import type { SyncQueueMessage } from './storage'

// Reclaim stuck processing rows after this threshold (15 min).
// Workers evicted mid-handler (CPU limit, OOM, deploy) leave rows stuck at 'processing'.
const STUCK_CUTOFF_MS = 15 * 60 * 1000

/**
 * Returns the canonical source row for a manga, with syncPriority-aware fallback.
 *
 * 1. Try the row with the lowest non-null syncPriority.
 * 2. If none, fall back to the most recently synced source row.
 * 3. Returns null when no source row exists for this manga at all.
 *
 * Prevents mangas from becoming unmanageable when their primary source row
 * is deleted. Routes that previously filtered WHERE isPrimary = true should
 * use this helper instead.
 */
export const getPrimarySourceRow = async (
  db: ReturnType<typeof useDrizzle>,
  mangaId: string
): Promise<typeof mangaSources.$inferSelect | null> => {
  // Try the highest-priority source (lowest syncPriority value).
  const primary = await db.select()
    .from(mangaSources)
    .where(and(
      eq(mangaSources.mangaId, mangaId),
      isNotNull(mangaSources.syncPriority)
    ))
    .orderBy(asc(mangaSources.syncPriority))
    .limit(1)
    .get()

  if (primary) return primary

  // Fall back to the most recently synced source row for this manga.
  const fallback = await db.select()
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(desc(mangaSources.lastSyncedAt))
    .limit(1)
    .get()

  return fallback ?? null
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
 *   4. Job is 'processing' (recent) or 'completed' -> claim denied
 *      (protects against concurrent redeliveries and double-processing).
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
  // rows and stuck processing rows (STUCK_CUTOFF_MS).
  const now = Date.now()
  const cutoff = now - STUCK_CUTOFF_MS
  const claimMetadata = context ? buildJobClaimMetadata(context) : null
  const result = await database
    .prepare(
      `INSERT INTO processed_jobs (job_id, processed_at, claimed_at, status, metadata)
       VALUES (?1, ?2, ?2, 'processing', ?4)
       ON CONFLICT (job_id) DO UPDATE
         SET processed_at = ?2,
             claimed_at = ?2,
             status = 'processing',
             metadata = ?4
         WHERE processed_jobs.status = 'failed'
            OR (processed_jobs.status = 'processing' AND processed_jobs.claimed_at < ?3)
       RETURNING job_id`
    )
    .bind(jobId, now, cutoff, claimMetadata)
    .first<{ job_id: string }>()

  return result?.job_id === jobId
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
      status: 'completed',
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
      status: 'failed',
      metadata: JSON.stringify({
        ...existing,
        error: formatJobError(error),
        ...extraMetadata
      })
    })
    .where(eq(processedJobs.jobId, jobId))
}
