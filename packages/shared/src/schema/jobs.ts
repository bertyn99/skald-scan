import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

import { ProcessedJobStatus } from '../constants'

// Idempotency store for queue workers (import-manga, sync-chapters,
// download-pages, extract-zip). Every worker must check this before doing work.
export const processedJobs = sqliteTable('processed_jobs', {
  jobId: text('job_id').primaryKey(),
  processedAt: integer('processed_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
  status: text('status', {
    enum: [
      ProcessedJobStatus.Processing,
      ProcessedJobStatus.Completed,
      ProcessedJobStatus.Failed,
      ProcessedJobStatus.Cancelled
    ]
  }).notNull(),
  metadata: text('metadata'), // JSON string
  // Denormalized from metadata.chapterId so findJobsForChapter / reclaim can
  // use an index instead of json_extract on every admit and sync-range.
  chapterId: text('chapter_id'),
  // H1 fix: timestamp set by claimQueueJob so stuck 'processing' rows
  // can be reclaimed after STUCK_CUTOFF_MS (default 15 min).
  claimedAt: integer('claimed_at', { mode: 'timestamp_ms' })
},
  (table) => [
    // claimQueueJob: WHERE status = 'processing' AND claimed_at < ? (stuck reclamation).
    // Equality column (status) first so the planner can seek directly to 'processing'.
    index('processed_jobs_status_claimed_idx').on(table.status, table.claimedAt),
    // Admin jobs page + pruneProcessedJobs: WHERE status = ? ORDER BY processed_at DESC.
    index('processed_jobs_status_processed_idx').on(table.status, table.processedAt),
    index('processed_jobs_chapter_status_idx').on(table.chapterId, table.status)
  ]
  )
