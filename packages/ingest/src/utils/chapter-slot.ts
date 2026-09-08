import { ChapterStatus } from '@skald-scan/shared'

import { isJobClaimStale } from './queue-jobs.ts'

export type ChapterSlotIntent = 'fill' | 'cover' | 'replace'

export type ChapterSlotOccupant = {
  id: string
  status: string | null
  sourceId: string | null
  pagesCount: number | null
  pageRowCount?: number
}

export type ChapterSlotJob = {
  jobId: string
  claimedAt: Date | number | null
}

export type DecideChapterSlotInput = {
  intent: ChapterSlotIntent
  actingChapterId?: string
  actingJobId?: string
  targetSourceId?: string
  occupants: ChapterSlotOccupant[]
  jobs: ChapterSlotJob[]
  now?: number
}

export type ChapterSlotDecision =
  | { action: 'proceed' }
  | { action: 'skipConcurrent' }
  | { action: 'supersedeSibling', availableChapterId: string }
  | { action: 'defer' }

export function chapterSlotKey(
  chapterNumber: number,
  language: string | null | undefined
): string {
  return `${chapterNumber}:${(language ?? 'en').toLowerCase()}`
}

function hasFreshConcurrentJob(
  jobs: ChapterSlotJob[],
  actingJobId: string | undefined,
  now: number
): boolean {
  return jobs.some(job =>
    job.jobId !== actingJobId && !isJobClaimStale(job.claimedAt, now)
  )
}

function isReadableAvailable(occupant: ChapterSlotOccupant): boolean {
  return occupant.status === ChapterStatus.Available && (occupant.pagesCount ?? 0) > 0
}

function findAvailableSibling(
  occupants: ChapterSlotOccupant[],
  actingChapterId: string | undefined
): ChapterSlotOccupant | undefined {
  return occupants.find(occupant =>
    occupant.id !== actingChapterId && isReadableAvailable(occupant)
  )
}

function decideFill(input: DecideChapterSlotInput, now: number): ChapterSlotDecision {
  if (hasFreshConcurrentJob(input.jobs, input.actingJobId, now)) {
    return { action: 'skipConcurrent' }
  }

  const sibling = findAvailableSibling(input.occupants, input.actingChapterId)
  if (sibling) {
    return { action: 'supersedeSibling', availableChapterId: sibling.id }
  }

  return { action: 'proceed' }
}

function decideCover(input: DecideChapterSlotInput): ChapterSlotDecision {
  const available = input.occupants.find(occupant => isReadableAvailable(occupant))
  if (available) {
    return { action: 'supersedeSibling', availableChapterId: available.id }
  }

  if (input.occupants.some(occupant =>
    occupant.status === ChapterStatus.Processing
    || occupant.status === ChapterStatus.Pending
  )) {
    return { action: 'defer' }
  }

  return { action: 'proceed' }
}

function decideReplace(input: DecideChapterSlotInput, now: number): ChapterSlotDecision {
  const existing = input.occupants.find(occupant => occupant.id === input.actingChapterId)
    ?? input.occupants[0]

  if (!existing || existing.status !== ChapterStatus.Processing) {
    return { action: 'proceed' }
  }

  if (existing.sourceId === input.targetSourceId) {
    return { action: 'proceed' }
  }

  const pageRowCount = existing.pageRowCount ?? 0
  const pagesIncomplete = pageRowCount === 0 || (existing.pagesCount ?? 0) === 0
  const hasActiveFreshJob = input.jobs.some(job => !isJobClaimStale(job.claimedAt, now))
  const jobMissingOrStale = input.jobs.length === 0 || !hasActiveFreshJob

  if (pagesIncomplete || jobMissingOrStale) {
    return { action: 'proceed' }
  }

  return { action: 'defer' }
}

export function isStaleDownloadSource(
  chapter: { sourceId: string | null, sourceChapterId: string | null },
  message: { sourceId: string, sourceChapterId: string }
): boolean {
  if (chapter.sourceId && chapter.sourceId !== message.sourceId) {
    return true
  }
  if (
    chapter.sourceId === message.sourceId
    && chapter.sourceChapterId
    && chapter.sourceChapterId !== message.sourceChapterId
  ) {
    return true
  }
  return false
}

export function decideChapterSlot(input: DecideChapterSlotInput): ChapterSlotDecision {
  const now = input.now ?? Date.now()
  switch (input.intent) {
    case 'fill':
      return decideFill(input, now)
    case 'cover':
      return decideCover(input)
    case 'replace':
      return decideReplace(input, now)
    default: {
      const _exhaustive: never = input.intent
      throw new Error(`Unhandled chapter-slot intent: ${String(_exhaustive)}`)
    }
  }
}
