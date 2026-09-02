import { ChapterStatus, chapters, manga, mangaSources, ProcessedJobStatus, SyncStatus } from '@skald-scan/shared'
import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'

import { type D1Binding, useDrizzle } from '../utils/drizzle'
import { logger } from '../utils/logger'
import {
  cancelQueueJob,
  findJobsForChapter,
  isJobClaimStale,
  QUEUE_PENDING_GRACE_MS,
  STUCK_JOB_CUTOFF_MS
} from '../utils/queue-jobs'
import { purgeChapterStorage } from '../utils/chapter-operations'
import { markSourceIdle } from '../utils/source-sync-phase'
import type { StorageBucketBinding } from '../utils/storage'

const RECLAIM_BATCH_LIMIT = 50
const MAX_RECLAIM_PASSES = 20

export { QUEUE_PENDING_GRACE_MS }

export type ReclaimStuckProcessingResult = {
  scanned: number
  reclaimed: number
  chapterIds: string[]
}

function toEpochMs(value: Date | number | null | undefined): number | null {
  if (value == null) {
    return null
  }
  const ms = value instanceof Date ? value.getTime() : Number(value)
  return Number.isFinite(ms) ? ms : null
}

function shouldReclaimChapter(args: {
  updatedAt: Date | number | null
  jobs: Array<{
    status: string
    claimedAt: Date | number | null
    processedAt?: Date | number | null
  }>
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

/**
 * Reset chapters stuck in Processing with abandoned download work so the next
 * Download wave can admit them again.
 *
 * Reclaim when the chapter is Processing and:
 * - a linked Job is already failed / cancelled *and* that Job is not older
 *   than the Chapter's updatedAt (a newer updatedAt means the wave re-admitted
 *   the Chapter and a download-pages message may still be queued), or
 * - updatedAt is older than STUCK_JOB_CUTOFF_MS and the processing Job claim
 *   is stale, or
 * - there is no live Job (including only historical completed Jobs) and
 *   updatedAt exceeds QUEUE_PENDING_GRACE_MS (avoids racing unclaimed CF
 *   queue messages after re-admit).
 *
 * A Chapter cannot stay Processing when every linked Job is already terminal
 * *and* the queue-pending grace has elapsed.
 */
export async function reclaimStuckProcessingChapters(
  env: { DB: D1Binding, STORAGE?: StorageBucketBinding },
  now = Date.now()
): Promise<ReclaimStuckProcessingResult> {
  const scannedIds = new Set<string>()
  const reclaimedIds: string[] = []

  for (let pass = 0; pass < MAX_RECLAIM_PASSES; pass++) {
    const batch = await reclaimStuckProcessingBatch(env, now)
    if (batch.scannedIds.length === 0) {
      break
    }

    const newScanned = batch.scannedIds.filter(id => !scannedIds.has(id))
    for (const id of batch.scannedIds) {
      scannedIds.add(id)
    }
    reclaimedIds.push(...batch.chapterIds)

    if (newScanned.length === 0 || batch.chapterIds.length === 0 || batch.scannedIds.length < RECLAIM_BATCH_LIMIT) {
      break
    }
  }

  if (reclaimedIds.length > 0) {
    logger.info('Reclaimed stuck processing chapters', {
      scanned: scannedIds.size,
      reclaimed: reclaimedIds.length
    })
  }

  return {
    scanned: scannedIds.size,
    reclaimed: reclaimedIds.length,
    chapterIds: reclaimedIds
  }
}

async function reclaimStuckProcessingBatch(
  env: { DB: D1Binding, STORAGE?: StorageBucketBinding },
  now: number
): Promise<{ scannedIds: string[], chapterIds: string[] }> {
  const db = useDrizzle(env.DB)
  const cutoff = new Date(now - STUCK_JOB_CUTOFF_MS)

  const candidates = await db.select({
    id: chapters.id,
    updatedAt: chapters.updatedAt
  })
    .from(chapters)
    .innerJoin(manga, eq(chapters.mangaId, manga.id))
    .where(and(
      isNull(manga.deletedAt),
      eq(chapters.status, ChapterStatus.Processing),
      or(
        lt(chapters.updatedAt, cutoff),
        // Job already terminal — do not wait for the 15m updatedAt cutoff.
        sql`exists (
          select 1 from processed_jobs
          where json_extract(processed_jobs.metadata, '$.chapterId') = ${chapters.id}
            and processed_jobs.status in ('failed', 'cancelled')
            and processed_jobs.processed_at >= ${chapters.updatedAt}
        )`
      )
    ))
    .orderBy(asc(chapters.updatedAt))
    .limit(RECLAIM_BATCH_LIMIT)
    .all()

  if (candidates.length === 0) {
    return { scannedIds: [], chapterIds: [] }
  }

  const toReclaim: string[] = []

  for (const candidate of candidates) {
    const jobs = await findJobsForChapter(env.DB, candidate.id, [
      ProcessedJobStatus.Processing,
      ProcessedJobStatus.Failed,
      ProcessedJobStatus.Cancelled,
      ProcessedJobStatus.Completed
    ])
    if (!shouldReclaimChapter({
      updatedAt: candidate.updatedAt ?? null,
      jobs,
      now
    })) {
      continue
    }

    for (const job of jobs) {
      if (job.status === ProcessedJobStatus.Processing) {
        await cancelQueueJob(env.DB, job.jobId, 'Stuck processing chapter reclaim')
      }
    }
    toReclaim.push(candidate.id)
  }

  if (toReclaim.length === 0) {
    return { scannedIds: candidates.map(row => row.id), chapterIds: [] }
  }

  for (let i = 0; i < toReclaim.length; i += 50) {
    const chunk = toReclaim.slice(i, i + 50)
    await db.update(chapters)
      .set({
        status: ChapterStatus.Pending,
        nextAttemptAt: null
      })
      .where(inArray(chapters.id, chunk))
  }

  if (env.STORAGE) {
    await purgeChapterStorage({ DB: env.DB, STORAGE: env.STORAGE }, toReclaim)
  }

  return {
    scannedIds: candidates.map(row => row.id),
    chapterIds: toReclaim
  }
}

export type ReclaimStuckSyncingResult = {
  scanned: number
  reset: number
  sourceRowIds: string[]
}

/**
 * Reset manga_sources rows stuck in Syncing longer than STUCK_JOB_CUTOFF_MS
 * so scheduled sync can pick them up again.
 */
export async function reclaimStuckSyncingSources(
  env: { DB: D1Binding },
  now = Date.now()
): Promise<ReclaimStuckSyncingResult> {
  const db = useDrizzle(env.DB)
  const cutoff = new Date(now - STUCK_JOB_CUTOFF_MS)

  const candidates = await db.select({
    id: mangaSources.id
  })
    .from(mangaSources)
    .innerJoin(manga, eq(mangaSources.mangaId, manga.id))
    .where(and(
      isNull(manga.deletedAt),
      eq(mangaSources.syncStatus, SyncStatus.Syncing),
      or(
        isNull(mangaSources.updatedAt),
        lt(mangaSources.updatedAt, cutoff)
      )
    ))
    .limit(RECLAIM_BATCH_LIMIT)
    .all()

  if (candidates.length === 0) {
    return { scanned: 0, reset: 0, sourceRowIds: [] }
  }

  const ids = candidates.map(row => row.id)
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    await markSourceIdle(db, { sourceRowIds: chunk }, {
      lastError: 'Reset stuck Syncing status'
    })
  }

  logger.info('Reclaimed stuck Syncing manga_sources', {
    scanned: candidates.length,
    reset: ids.length
  })

  return {
    scanned: candidates.length,
    reset: ids.length,
    sourceRowIds: ids
  }
}
