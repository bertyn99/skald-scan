import { ChapterStatus, chapters, manga, mangaSources, ProcessedJobStatus, SyncStatus } from '@skald-scan/shared'
import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'

import { type D1Binding, useDrizzle } from './drizzle.ts'
import { log } from './logger.ts'
import {
  cancelQueueJob,
  findJobsForChapter,
  QUEUE_PENDING_GRACE_MS,
  STUCK_JOB_CUTOFF_MS
} from './queue-jobs.ts'
import { shouldReclaimChapter } from './reclaim-policy.ts'
import { purgeChapterStorage } from './chapter-operations.ts'
import { markSourceIdle } from './source-sync-phase.ts'
import type { StorageBucketBinding } from './storage.ts'

const RECLAIM_BATCH_LIMIT = 50
const MAX_RECLAIM_PASSES = 20

export { QUEUE_PENDING_GRACE_MS }

export { shouldReclaimChapter } from './reclaim-policy.ts'

export type ReclaimStuckProcessingResult = {
  scanned: number
  reclaimed: number
  chapterIds: string[]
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
  now = Date.now(),
  options?: { mangaId?: string }
): Promise<ReclaimStuckProcessingResult> {
  const scannedIds = new Set<string>()
  const reclaimedIds: string[] = []

  for (let pass = 0; pass < MAX_RECLAIM_PASSES; pass++) {
    const batch = await reclaimStuckProcessingBatch(env, now, options?.mangaId)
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
    log.info({
      action: 'reclaim-stuck-chapters',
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
  now: number,
  mangaId?: string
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
      mangaId ? eq(chapters.mangaId, mangaId) : undefined,
      or(
        lt(chapters.updatedAt, cutoff),
        // Job already terminal — do not wait for the 15m updatedAt cutoff.
        sql`exists (
          select 1 from processed_jobs
          where processed_jobs.chapter_id = ${chapters.id}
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

  const reclaimedIds: string[] = []
  for (let i = 0; i < toReclaim.length; i += 50) {
    const chunk = toReclaim.slice(i, i + 50)
    const updated = await db.update(chapters)
      .set({
        status: ChapterStatus.Pending,
        nextAttemptAt: null
      })
      .where(and(
        inArray(chapters.id, chunk),
        eq(chapters.status, ChapterStatus.Processing)
      ))
      .returning({ id: chapters.id })
    for (const row of updated) {
      reclaimedIds.push(row.id)
    }
  }

  if (env.STORAGE && reclaimedIds.length > 0) {
    await purgeChapterStorage({ DB: env.DB, STORAGE: env.STORAGE }, reclaimedIds)
  }

  return {
    scannedIds: candidates.map(row => row.id),
    chapterIds: reclaimedIds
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

  log.info({
    action: 'reclaim-stuck-syncing-sources',
    scanned: candidates.length,
    reset: ids.length
  })

  return {
    scanned: candidates.length,
    reset: ids.length,
    sourceRowIds: ids
  }
}
