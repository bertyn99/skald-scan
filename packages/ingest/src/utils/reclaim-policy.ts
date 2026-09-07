import { ProcessedJobStatus } from '@skald-scan/shared'

import { isJobClaimStale, QUEUE_PENDING_GRACE_MS } from './queue-jobs.ts'
import { isRateLimitedQueueRetryPending } from './queue-errors.ts'

function toEpochMs(value: Date | number | null | undefined): number | null {
  if (value == null) {
    return null
  }
  const ms = value instanceof Date ? value.getTime() : Number(value)
  return Number.isFinite(ms) ? ms : null
}

export type ReclaimChapterJob = {
  status: string
  claimedAt: Date | number | null
  processedAt?: Date | number | null
  retryReason?: string | null
  retryAfterSeconds?: number | null
}

export function shouldReclaimChapter(args: {
  updatedAt: Date | number | null
  jobs: ReclaimChapterJob[]
  now: number
}): boolean {
  const { updatedAt, jobs, now } = args
  const updatedMs = toEpochMs(updatedAt)

  const freshProcessing = jobs.some(
    job => job.status === 'processing' && !isJobClaimStale(job.claimedAt, now)
  )
  if (freshProcessing) {
    return false
  }

  // Cloudflare still owes a redelivery for this 429. Do not reset the Chapter
  // to Pending or the next wave will enqueue a duplicate download-pages Job.
  if (jobs.some(job => isRateLimitedQueueRetryPending(job, now))) {
    return false
  }

  const hasAbandonedJobEvidence = jobs.some((job) => {
    if (job.status === ProcessedJobStatus.Processing) {
      return isJobClaimStale(job.claimedAt, now)
    }
    if (
      job.status !== ProcessedJobStatus.Failed
      && job.status !== ProcessedJobStatus.Cancelled
    ) {
      return false
    }
    const jobMs = toEpochMs(job.processedAt) ?? toEpochMs(job.claimedAt)
    // Chapter status was bumped after this Job died (wave re-admit). The new
    // download-pages message may still be queued and unclaimed.
    if (updatedMs != null && jobMs != null && jobMs < updatedMs) {
      return false
    }
    return true
  })
  if (hasAbandonedJobEvidence) {
    return true
  }

  // No live Job — a message may still be sitting in the CF queue.
  const graceFrom = updatedMs ?? 0
  return now - graceFrom >= QUEUE_PENDING_GRACE_MS
}
