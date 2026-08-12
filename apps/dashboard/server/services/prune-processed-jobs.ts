import type { D1Binding } from '../utils/drizzle'

const DEFAULT_COMPLETED_RETENTION_DAYS = 30
const DEFAULT_FAILED_RETENTION_DAYS = 90
const DELETE_BATCH_SIZE = 5000

export type PruneProcessedJobsOptions = {
  completedRetentionDays?: number
  failedRetentionDays?: number
  /** Defaults to failedRetentionDays — cancelled is terminal like failed. */
  cancelledRetentionDays?: number
  batchSize?: number
  now?: number
}

export type PruneProcessedJobsResult = {
  deletedCompleted: number
  deletedFailed: number
  deletedCancelled: number
}

function daysToMs(days: number): number {
  return days * 24 * 60 * 60 * 1000
}

async function deleteBatch(
  database: D1Binding,
  status: 'completed' | 'failed' | 'cancelled',
  cutoffMs: number,
  batchSize: number
): Promise<number> {
  const result = await database
    .prepare(
      `DELETE FROM processed_jobs
       WHERE rowid IN (
         SELECT rowid FROM processed_jobs
         WHERE status = ?1 AND processed_at < ?2
         LIMIT ?3
       )`
    )
    .bind(status, cutoffMs, batchSize)
    .run()

  return result.meta.changes ?? 0
}

export async function pruneProcessedJobs(
  database: D1Binding,
  options: PruneProcessedJobsOptions = {}
): Promise<PruneProcessedJobsResult> {
  const now = options.now ?? Date.now()
  const batchSize = options.batchSize ?? DELETE_BATCH_SIZE
  const completedRetentionDays = options.completedRetentionDays ?? DEFAULT_COMPLETED_RETENTION_DAYS
  const failedRetentionDays = options.failedRetentionDays ?? DEFAULT_FAILED_RETENTION_DAYS
  const cancelledRetentionDays = options.cancelledRetentionDays ?? failedRetentionDays

  const completedCutoff = now - daysToMs(completedRetentionDays)
  const failedCutoff = now - daysToMs(failedRetentionDays)
  const cancelledCutoff = now - daysToMs(cancelledRetentionDays)

  let deletedCompleted = 0
  let deletedFailed = 0
  let deletedCancelled = 0

  for (;;) {
    const batch = await deleteBatch(database, 'completed', completedCutoff, batchSize)
    deletedCompleted += batch
    if (batch < batchSize) {
      break
    }
  }

  for (;;) {
    const batch = await deleteBatch(database, 'failed', failedCutoff, batchSize)
    deletedFailed += batch
    if (batch < batchSize) {
      break
    }
  }

  for (;;) {
    const batch = await deleteBatch(database, 'cancelled', cancelledCutoff, batchSize)
    deletedCancelled += batch
    if (batch < batchSize) {
      break
    }
  }

  return { deletedCompleted, deletedFailed, deletedCancelled }
}
