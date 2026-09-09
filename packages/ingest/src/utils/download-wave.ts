import { ChapterStatus } from '@skald-scan/shared'

import {
  claimChapterForDownloadWave,
  findAvailableSibling,
  listInFlightDownloadCounts,
  listPendingDownloads,
  markChapterUnavailable,
  releaseChapterToPending
} from '../queries/chapters.ts'
import { decideChapterSlot } from './chapter-slot.ts'
import { useDrizzle } from './drizzle.ts'
import { log } from './logger.ts'
import { findProcessingJobsForChapter, QUEUE_PENDING_GRACE_MS } from './queue-jobs.ts'
import { reclaimStuckProcessingChapters } from './reclaim-stuck-chapters.ts'
import {
  createSourceRateLimitStore,
  listSourceCooldownSeconds
} from './source-rate-limit.ts'
import type { IngestEnv, QueueBinding } from './storage.ts'

async function sendDownloadQueueMessage(
  queue: QueueBinding,
  message: {
    type: 'download-pages'
    jobId: string
    mangaId: string
    chapterId: string
    sourceId: string
    sourceChapterId: string
  },
  options?: { delaySeconds?: number }
): Promise<void> {
  const delaySeconds = options?.delaySeconds
  if (delaySeconds && delaySeconds > 0) {
    await queue.send(message, { delaySeconds })
  } else {
    await queue.send(message)
  }
}

/** Fill-order window: max Processing Chapters per Manga. */
export const DOWNLOAD_WAVE_SIZE = 10

/** Max Page download Jobs in flight for one Source across the Catalog. */
export const SOURCE_DOWNLOAD_IN_FLIGHT = 6

/** Pending rows the global admit looks at (Fill-order look-ahead, not a cap). */
export const DOWNLOAD_PENDING_LOOKAHEAD = 80

/** Seconds between admits to the same Source in one wave. */
export const SOURCE_ADMIT_STAGGER_SECONDS = 10

/** Cloudflare Queues max `delaySeconds` on send / retry (12 hours). */
export const MAX_QUEUE_DELAY_SECONDS = 12 * 60 * 60

/**
 * Delayed send occupies a Processing slot with no Job row until delivery.
 * Stay inside reclaim grace so the next wave does not clone the Chapter.
 */
export const MAX_DOWNLOAD_SEND_DELAY_SECONDS = Math.min(
  MAX_QUEUE_DELAY_SECONDS,
  Math.floor(QUEUE_PENDING_GRACE_MS / 1000) - 60
)

export type DownloadWaveCandidate = {
  id: string
  mangaId: string
  chapterNumber: number
  language: string
  sourceId: string | null
  sourceChapterId: string | null
  syncPriority?: number | null
}

type PickDownloadWaveInput<T extends DownloadWaveCandidate> = {
  pending: T[]
  inFlightByManga?: ReadonlyMap<string, number>
  inFlightBySource?: ReadonlyMap<string, number>
  mangaWaveSize?: number
  sourceInFlightCap?: number
  priorityChapterIds?: ReadonlySet<string>
  blockedSourceIds?: ReadonlySet<string>
}

function pendingSourceRank(ch: DownloadWaveCandidate): number {
  return ch.syncPriority ?? Number.POSITIVE_INFINITY
}

function bestPendingSourceRankByManga<T extends DownloadWaveCandidate>(
  pending: readonly T[]
): Map<string, number> {
  const best = new Map<string, number>()
  for (const ch of pending) {
    if (!ch.sourceId || !ch.sourceChapterId) {
      continue
    }
    const rank = pendingSourceRank(ch)
    const current = best.get(ch.mangaId)
    if (current === undefined || rank < current) {
      best.set(ch.mangaId, rank)
    }
  }
  return best
}

function fillOrderCompare<T extends DownloadWaveCandidate>(a: T, b: T): number {
  if (a.chapterNumber !== b.chapterNumber) {
    return a.chapterNumber - b.chapterNumber
  }
  const languageOrder = a.language.localeCompare(b.language)
  if (languageOrder !== 0) {
    return languageOrder
  }
  return a.id.localeCompare(b.id)
}

function roundRobinByManga<T extends DownloadWaveCandidate>(pending: readonly T[]): T[] {
  const queues = new Map<string, T[]>()
  for (const ch of pending) {
    const queue = queues.get(ch.mangaId)
    if (queue) {
      queue.push(ch)
    } else {
      queues.set(ch.mangaId, [ch])
    }
  }
  for (const queue of queues.values()) {
    queue.sort(fillOrderCompare)
  }
  const mangaIds = [...queues.keys()].sort((a, b) => a.localeCompare(b))
  const sequenced: T[] = []
  let added = true
  while (added) {
    added = false
    for (const mangaId of mangaIds) {
      const next = queues.get(mangaId)?.shift()
      if (!next) {
        continue
      }
      sequenced.push(next)
      added = true
    }
  }
  return sequenced
}

function pickDownloadWaveOnce<T extends DownloadWaveCandidate>(
  input: PickDownloadWaveInput<T>,
  skipBlocked: boolean
): T[] {
  const mangaWaveSize = input.mangaWaveSize ?? DOWNLOAD_WAVE_SIZE
  const sourceCap = input.sourceInFlightCap ?? SOURCE_DOWNLOAD_IN_FLIGHT
  const mangaCounts = new Map(input.inFlightByManga ?? [])
  const sourceCounts = new Map(input.inFlightBySource ?? [])
  const picked: T[] = []
  const priority = input.priorityChapterIds
  const blocked = input.blockedSourceIds
  const bestRankByManga = bestPendingSourceRankByManga(input.pending)

  const eligible = input.pending.filter(ch => {
    if (!ch.sourceChapterId || !ch.sourceId) {
      return false
    }
    if (skipBlocked && blocked?.has(ch.sourceId)) {
      return false
    }
    if (pendingSourceRank(ch) > (bestRankByManga.get(ch.mangaId) ?? Number.POSITIVE_INFINITY)) {
      return false
    }
    return true
  })
  const priorityRows = eligible.filter(ch => priority?.has(ch.id))
  const rest = eligible.filter(ch => !priority?.has(ch.id))
  const sequenced = [...roundRobinByManga(priorityRows), ...roundRobinByManga(rest)]

  for (const ch of sequenced) {
    const sourceId = ch.sourceId
    if (!sourceId) {
      continue
    }
    const mangaCount = mangaCounts.get(ch.mangaId) ?? 0
    const sourceCount = sourceCounts.get(sourceId) ?? 0
    if (mangaCount >= mangaWaveSize) {
      continue
    }
    if (sourceCount >= sourceCap) {
      continue
    }
    picked.push(ch)
    mangaCounts.set(ch.mangaId, mangaCount + 1)
    sourceCounts.set(sourceId, sourceCount + 1)
  }

  return picked
}

export function pickDownloadWave<T extends DownloadWaveCandidate>(
  input: PickDownloadWaveInput<T>
): T[] {
  const live = pickDownloadWaveOnce(input, true)
  if (live.length > 0 || !input.blockedSourceIds?.size) {
    return live
  }
  // Sole remaining work is a cooled-down Source: still admit so send can
  // delay until cooldown ends instead of leaving the wave empty.
  return pickDownloadWaveOnce(input, false)
}

export function sourceAdmitDelaySeconds(
  alreadyInFlight: number,
  admittedThisRound: number,
  staggerSeconds = SOURCE_ADMIT_STAGGER_SECONDS
): number {
  return (alreadyInFlight + admittedThisRound) * staggerSeconds
}

/**
 * Delay on queue *send* (not only retry). Courtesy stagger plus remaining
 * Source cooldown so a 10-minute MangaPill 429 does not enqueue more work now.
 */
export function sourceDownloadSendDelaySeconds(
  alreadyInFlight: number,
  admittedThisRound: number,
  cooldownSeconds = 0,
  staggerSeconds = SOURCE_ADMIT_STAGGER_SECONDS
): number {
  const stagger = sourceAdmitDelaySeconds(
    alreadyInFlight,
    admittedThisRound,
    staggerSeconds
  )
  const delay = stagger + Math.max(0, Math.floor(cooldownSeconds))
  return Math.min(delay, MAX_DOWNLOAD_SEND_DELAY_SECONDS)
}

export type AdmitDownloadWaveResult = {
  dispatched: number
  failures: Array<{ chapterId: string, error: string }>
}

function hasDownloadQueue(
  env: Partial<IngestEnv>
): env is IngestEnv {
  return Boolean(env.DB && env.SYNC_DOWNLOAD_QUEUE)
}

/**
 * Admit Pending Chapters onto the Download queue in Fill order, respecting
 * the per-Manga Download wave and catalog-wide per-Source courtesy cap.
 */
export async function admitDownloadWave(
  env: Partial<IngestEnv>,
  mangaId?: string,
  options: { priorityChapterIds?: readonly string[] } = {}
): Promise<AdmitDownloadWaveResult> {
  if (!hasDownloadQueue(env)) {
    return { dispatched: 0, failures: [] }
  }

  // Processing with no live Job is a leaked slot. Heal before counting in-flight.
  await reclaimStuckProcessingChapters({
    DB: env.DB,
    ...(env.STORAGE ? { STORAGE: env.STORAGE } : {})
  }, Date.now(), mangaId ? { mangaId } : undefined)

  const db = useDrizzle(env.DB)
  const failures: Array<{ chapterId: string, error: string }> = []
  let dispatched = 0
  const now = new Date()
  const priorityChapterIds = options.priorityChapterIds ?? []

  const [{ byManga, bySource }, pending] = await Promise.all([
    // Only Processing updated within QUEUE_PENDING_GRACE_MS counts. Older
    // Processing with no live job must not fill the wave (leaked slots).
    listInFlightDownloadCounts(db),
    listPendingDownloads(db, {
      limit: DOWNLOAD_PENDING_LOOKAHEAD,
      ...(mangaId
        ? { mangaId }
        : { perMangaLimit: DOWNLOAD_WAVE_SIZE }),
      now,
      extraChapterIds: priorityChapterIds
    })
  ])

  const rateLimitStore = createSourceRateLimitStore(env.CACHE)
  const pendingSourceIds = [
    ...new Set(
      pending
        .map(ch => ch.sourceId)
        .filter((sourceId): sourceId is string => Boolean(sourceId))
    )
  ]
  const sourceCooldownSeconds = rateLimitStore
    ? await listSourceCooldownSeconds(rateLimitStore, pendingSourceIds)
    : new Map<string, number>()
  const blockedSourceIds = new Set(sourceCooldownSeconds.keys())

  const picked = pickDownloadWave({
    pending: pending.map(ch => ({
      ...ch,
      language: ch.language ?? ''
    })),
    inFlightByManga: byManga,
    inFlightBySource: bySource,
    ...(priorityChapterIds.length > 0
      ? { priorityChapterIds: new Set(priorityChapterIds) }
      : {}),
    ...(blockedSourceIds.size > 0 ? { blockedSourceIds } : {})
  })

  const admittedThisSource = new Map<string, number>()
  const initialBySource = new Map(bySource)

  for (const ch of picked) {
    if (!ch.sourceChapterId || !ch.sourceId) {
      continue
    }

    const claimed = await claimChapterForDownloadWave(db, ch.id, now)
    if (!claimed) {
      continue
    }

    const [existingJobs, sibling] = await Promise.all([
      findProcessingJobsForChapter(env.DB, ch.id),
      findAvailableSibling(db, {
        mangaId: ch.mangaId,
        chapterNumber: ch.chapterNumber,
        language: ch.language,
        excludeChapterId: ch.id
      })
    ])

    const decision = decideChapterSlot({
      intent: 'fill',
      actingChapterId: ch.id,
      occupants: sibling
        ? [{
            id: sibling.id,
            status: ChapterStatus.Available,
            sourceId: null,
            pagesCount: sibling.pagesCount
          }]
        : [],
      jobs: existingJobs
    })

    switch (decision.action) {
      case 'skipConcurrent':
        await releaseChapterToPending(db, ch.id)
        log.info({
          action: 'download-wave-skip-concurrent',
          chapterId: ch.id,
          mangaId: ch.mangaId
        })
        continue
      case 'supersedeSibling':
      case 'defer':
        await markChapterUnavailable(db, ch.id)
        continue
      case 'proceed':
        break
      default: {
        const _exhaustive: never = decision
        throw new Error(`Unhandled chapter-slot decision: ${String(_exhaustive)}`)
      }
    }

    const alreadyInFlight = initialBySource.get(ch.sourceId) ?? 0
    const admitted = admittedThisSource.get(ch.sourceId) ?? 0
    const cooldownSeconds = sourceCooldownSeconds.get(ch.sourceId) ?? 0
    const delaySeconds = sourceDownloadSendDelaySeconds(
      alreadyInFlight,
      admitted,
      cooldownSeconds
    )
    admittedThisSource.set(ch.sourceId, admitted + 1)

    try {
      await sendDownloadQueueMessage(env.SYNC_DOWNLOAD_QUEUE, {
        type: 'download-pages',
        jobId: crypto.randomUUID(),
        mangaId: ch.mangaId,
        chapterId: ch.id,
        sourceId: ch.sourceId,
        sourceChapterId: ch.sourceChapterId
      }, delaySeconds > 0 ? { delaySeconds } : undefined)
      if (cooldownSeconds > 0) {
        log.info({
          action: 'download-wave-delay-send',
          chapterId: ch.id,
          sourceId: ch.sourceId,
          delaySeconds,
          cooldownSeconds
        })
      }
      dispatched++
    } catch (error) {
      const errorText = String(error)
      failures.push({ chapterId: ch.id, error: errorText })
      await releaseChapterToPending(db, ch.id)
      log.warn({
        action: 'download-wave-dispatch-failed',
        chapterId: ch.id,
        sourceChapterId: ch.sourceChapterId,
        error: errorText
      })
    }
  }

  return { dispatched, failures }
}
