import { ChapterStatus, chapters, manga, mangaSources, ProcessedJobStatus, SyncStatus } from '@skald-scan/shared'
import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm'

import { type D1Binding, useDrizzle } from '../utils/drizzle'
import { logger } from '../utils/logger'
import {
  cancelQueueJob,
  findJobsForChapter,
  isJobClaimStale,
  STUCK_JOB_CUTOFF_MS
} from '../utils/queue-jobs'
import { purgeChapterStorage } from '../utils/chapter-operations'
import { markSourceIdle } from '../utils/source-sync-phase'
import type { StorageBucketBinding } from '../utils/storage'

const RECLAIM_BATCH_LIMIT = 50

/**
 * Extra grace when no processed_jobs row exists for the chapter.
 * download-pages is claimed only when the worker starts — a message can sit in
 * the CF queue for a long time under backlog without a processed_jobs row.
 * Reclaiming those chapters would race the still-pending worker.
 */
export const QUEUE_PENDING_GRACE_MS = STUCK_JOB_CUTOFF_MS * 2

export type ReclaimStuckProcessingResult = {
  scanned: number
  reclaimed: number
  chapterIds: string[]
}

function shouldReclaimChapter(args: {
  updatedAt: Date | number | null
  jobs: Array<{ status: string, claimedAt: Date | number | null }>
  now: number
}): boolean {
  const { updatedAt, jobs, now } = args

  const freshProcessing = jobs.some(
    job => job.status === 'processing' && !isJobClaimStale(job.claimedAt, now)
  )
  if (freshProcessing) {
    return false
  }

  const hasAbandonedJobEvidence = jobs.some(
    job =>
      job.status === 'failed'
      || job.status === 'cancelled'
      || (job.status === 'processing' && isJobClaimStale(job.claimedAt, now))
  )
  if (hasAbandonedJobEvidence) {
    return true
  }

  // No processed_jobs row (or only completed) — message may still be queued.
  // Wait for extended grace before treating as orphan.
  const updatedMs = updatedAt instanceof Date
    ? updatedAt.getTime()
    : updatedAt == null
      ? 0
      : Number(updatedAt)
  if (!Number.isFinite(updatedMs)) {
    return false
  }
  return now - updatedMs >= QUEUE_PENDING_GRACE_MS
}

/**
 * Reset chapters stuck in Processing with abandoned download work so the next
 * sync-chapters run can re-cover them (coveredKeys drops Unavailable rows).
 *
 * Reclaim when:
 * - status is Processing and updatedAt is older than STUCK_JOB_CUTOFF_MS, AND
 * - there is a failed, cancelled, or stale processing job for the chapter, OR
 * - there is no job row at all and updatedAt exceeds QUEUE_PENDING_GRACE_MS
 *   (avoids racing unclaimed CF queue messages).
 */
export async function reclaimStuckProcessingChapters(
  env: { DB: D1Binding, STORAGE: StorageBucketBinding },
  now = Date.now()
): Promise<ReclaimStuckProcessingResult> {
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
      lt(chapters.updatedAt, cutoff)
    ))
    .limit(RECLAIM_BATCH_LIMIT)
    .all()

  if (candidates.length === 0) {
    return { scanned: 0, reclaimed: 0, chapterIds: [] }
  }

  const toReclaim: string[] = []

  for (const candidate of candidates) {
    const jobs = await findJobsForChapter(env.DB, candidate.id, [
      ProcessedJobStatus.Processing,
      ProcessedJobStatus.Failed,
      ProcessedJobStatus.Cancelled
    ])
    if (!shouldReclaimChapter({
      updatedAt: candidate.updatedAt ?? null,
      jobs,
      now
    })) {
      continue
    }

    for (const job of jobs) {
      if (job.status === 'processing') {
        await cancelQueueJob(env.DB, job.jobId, 'Stuck processing chapter reclaim')
      }
    }
    toReclaim.push(candidate.id)
  }

  if (toReclaim.length === 0) {
    return { scanned: candidates.length, reclaimed: 0, chapterIds: [] }
  }

  for (let i = 0; i < toReclaim.length; i += 50) {
    const chunk = toReclaim.slice(i, i + 50)
    await db.update(chapters)
      .set({ status: ChapterStatus.Unavailable })
      .where(inArray(chapters.id, chunk))
  }

  await purgeChapterStorage(env, toReclaim)

  logger.info('Reclaimed stuck processing chapters', {
    scanned: candidates.length,
    reclaimed: toReclaim.length
  })

  return {
    scanned: candidates.length,
    reclaimed: toReclaim.length,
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
