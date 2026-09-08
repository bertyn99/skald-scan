export type JobStatusForFinish = 'processing' | 'completed' | 'failed' | 'cancelled'

export type JobFinishTone
  = | 'stored'
    | 'empty'
    | 'skipped'
    | 'partial'
    | 'unrecorded'
    | 'none'

export type PageSkipReason = 'duplicate' | 'concurrent' | 'stale-source'

export type JobFinishEvent
  = | {
      type: 'pages'
      outcome: 'stored'
      listed: number
      stored: number
    }
    | {
      type: 'pages'
      outcome: 'skipped'
      reason: PageSkipReason
      availableChapterId?: string
      messageSourceId?: string
      chapterSourceId?: string
    }
    | {
      type: 'sync-chapters'
      newChapters: number
      skippedDuplicates?: number
      prunedDuplicates?: number
      downloadWaveDispatched?: number
      downloadWaveFailures?: number
    }
    | {
      type: 'resolve-fallback'
      sourcesDiscovered: number
    }

export type JobFinishView = {
  summary: string | undefined
  tone: JobFinishTone
  pagesListed?: number
  pagesStored?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function assertPageCounts(listed: number, stored: number): void {
  if (!isFiniteCount(listed) || !isFiniteCount(stored)) {
    throw new Error('Page counts must be finite and >= 0')
  }
  if (stored > listed) {
    throw new Error('stored cannot exceed listed')
  }
}

function countLabel(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`
}

function pageTone(listed: number, stored: number): Exclude<JobFinishTone, 'skipped' | 'unrecorded' | 'none'> {
  if (stored === 0 && listed === 0) {
    return 'empty'
  }
  if (stored === 0 || stored < listed) {
    return 'partial'
  }
  return 'stored'
}

function formatPagesSummary(listed: number, stored: number): string {
  if (listed === 0 && stored === 0) {
    return '0/0 pages listed'
  }
  return `${stored}/${listed} ${listed === 1 && stored === 1 ? 'page' : 'pages'} stored`
}

function formatSkipSummary(reason: PageSkipReason): string {
  switch (reason) {
    case 'duplicate':
      return 'Skipped — slot already has readable pages'
    case 'concurrent':
      return 'Skipped — download already in flight'
    case 'stale-source':
      return 'Skipped — Source no longer assigned'
    default: {
      const _exhaustive: never = reason
      throw new Error(`Unhandled skip reason: ${String(_exhaustive)}`)
    }
  }
}

function formatSyncSummary(event: Extract<JobFinishEvent, { type: 'sync-chapters' }>): string {
  const parts = [
    countLabel(event.newChapters, 'new chapter', 'new chapters')
  ]
  if (event.downloadWaveDispatched != null) {
    parts.push(`${event.downloadWaveDispatched} ${event.downloadWaveDispatched === 1 ? 'download' : 'downloads'} admitted`)
  }
  if ((event.skippedDuplicates ?? 0) > 0) {
    parts.push(`${event.skippedDuplicates} ${event.skippedDuplicates === 1 ? 'slot' : 'slots'} already filled`)
  }
  if ((event.downloadWaveFailures ?? 0) > 0) {
    parts.push(countLabel(event.downloadWaveFailures ?? 0, 'wave failure', 'wave failures'))
  }
  return parts.join(' · ')
}

function formatEvent(event: JobFinishEvent): JobFinishView {
  switch (event.type) {
    case 'pages': {
      switch (event.outcome) {
        case 'stored':
          return {
            summary: formatPagesSummary(event.listed, event.stored),
            tone: pageTone(event.listed, event.stored),
            pagesListed: event.listed,
            pagesStored: event.stored
          }
        case 'skipped':
          return {
            summary: formatSkipSummary(event.reason),
            tone: 'skipped'
          }
        default: {
          const _exhaustive: never = event
          throw new Error(`Unhandled pages outcome: ${String(_exhaustive)}`)
        }
      }
    }
    case 'sync-chapters':
      return {
        summary: formatSyncSummary(event),
        tone: event.newChapters === 0 && (event.downloadWaveDispatched ?? 0) === 0 ? 'empty' : 'stored'
      }
    case 'resolve-fallback':
      return {
        summary: countLabel(event.sourcesDiscovered, 'source found', 'sources found'),
        tone: event.sourcesDiscovered === 0 ? 'empty' : 'stored'
      }
    default: {
      const _exhaustive: never = event
      throw new Error(`Unhandled job finish type: ${String(_exhaustive)}`)
    }
  }
}

function parseStoredPages(raw: Record<string, unknown>): JobFinishEvent | null {
  if (raw.outcome !== 'stored') {
    return null
  }
  if (!isFiniteCount(raw.listed) || !isFiniteCount(raw.stored)) {
    return null
  }
  return {
    type: 'pages',
    outcome: 'stored',
    listed: raw.listed,
    stored: raw.stored
  }
}

function parseSkippedPages(raw: Record<string, unknown>): JobFinishEvent | null {
  if (raw.outcome !== 'skipped') {
    return null
  }
  const reason = raw.reason
  if (reason !== 'duplicate' && reason !== 'concurrent' && reason !== 'stale-source') {
    return null
  }
  return {
    type: 'pages',
    outcome: 'skipped',
    reason,
    ...(typeof raw.availableChapterId === 'string' ? { availableChapterId: raw.availableChapterId } : {}),
    ...(typeof raw.messageSourceId === 'string' ? { messageSourceId: raw.messageSourceId } : {}),
    ...(typeof raw.chapterSourceId === 'string' ? { chapterSourceId: raw.chapterSourceId } : {})
  }
}

function parseFinishEnvelope(raw: unknown): JobFinishEvent | null {
  if (!isRecord(raw) || raw.v !== 1) {
    return null
  }

  switch (raw.type) {
    case 'pages': {
      return parseStoredPages(raw) ?? parseSkippedPages(raw)
    }
    case 'sync-chapters': {
      if (!isFiniteCount(raw.newChapters)) {
        return null
      }
      return {
        type: 'sync-chapters',
        newChapters: raw.newChapters,
        ...(isFiniteCount(raw.skippedDuplicates) ? { skippedDuplicates: raw.skippedDuplicates } : {}),
        ...(isFiniteCount(raw.downloadWaveDispatched) ? { downloadWaveDispatched: raw.downloadWaveDispatched } : {}),
        ...(isFiniteCount(raw.downloadWaveFailures) ? { downloadWaveFailures: raw.downloadWaveFailures } : {}),
        ...(isFiniteCount(raw.prunedDuplicates) ? { prunedDuplicates: raw.prunedDuplicates } : {})
      }
    }
    case 'resolve-fallback': {
      if (!isFiniteCount(raw.sourcesDiscovered)) {
        return null
      }
      return {
        type: 'resolve-fallback',
        sourcesDiscovered: raw.sourcesDiscovered
      }
    }
    default:
      return null
  }
}

function liftLegacy(parsed: Record<string, unknown>): JobFinishEvent | null {
  if (parsed.skippedDuplicate === true) {
    return {
      type: 'pages',
      outcome: 'skipped',
      reason: 'duplicate',
      ...(typeof parsed.availableChapterId === 'string' ? { availableChapterId: parsed.availableChapterId } : {})
    }
  }
  if (parsed.skippedConcurrent === true) {
    return { type: 'pages', outcome: 'skipped', reason: 'concurrent' }
  }
  if (parsed.skippedStaleSource === true) {
    return {
      type: 'pages',
      outcome: 'skipped',
      reason: 'stale-source',
      ...(typeof parsed.messageSourceId === 'string' ? { messageSourceId: parsed.messageSourceId } : {}),
      ...(typeof parsed.chapterSourceId === 'string' ? { chapterSourceId: parsed.chapterSourceId } : {})
    }
  }
  if (isFiniteCount(parsed.pagesCount) || isFiniteCount(parsed.pagesListed)) {
    const stored = isFiniteCount(parsed.pagesCount) ? parsed.pagesCount : 0
    const listed = isFiniteCount(parsed.pagesListed) ? parsed.pagesListed : stored
    return { type: 'pages', outcome: 'stored', listed, stored }
  }
  if (isFiniteCount(parsed.newChapters)) {
    return {
      type: 'sync-chapters',
      newChapters: parsed.newChapters,
      ...(isFiniteCount(parsed.skippedDuplicates) ? { skippedDuplicates: parsed.skippedDuplicates } : {}),
      ...(isFiniteCount(parsed.downloadWaveDispatched) ? { downloadWaveDispatched: parsed.downloadWaveDispatched } : {}),
      ...(isFiniteCount(parsed.downloadWaveFailures) ? { downloadWaveFailures: parsed.downloadWaveFailures } : {}),
      ...(isFiniteCount(parsed.prunedDuplicates) ? { prunedDuplicates: parsed.prunedDuplicates } : {})
    }
  }
  if (isFiniteCount(parsed.sourcesDiscovered)) {
    return { type: 'resolve-fallback', sourcesDiscovered: parsed.sourcesDiscovered }
  }
  const autoLinked = Array.isArray(parsed.autoLinked) ? parsed.autoLinked.length : 0
  const candidates = Array.isArray(parsed.candidates) ? parsed.candidates.length : 0
  if (autoLinked > 0 || candidates > 0) {
    return { type: 'resolve-fallback', sourcesDiscovered: autoLinked + candidates }
  }
  return null
}

function isPageJobType(parsed: Record<string, unknown>): boolean {
  return parsed.type === 'download-pages' || parsed.type === 'extract-zip'
}

export function encodeJobFinish(event: JobFinishEvent): Record<string, unknown> {
  switch (event.type) {
    case 'pages': {
      switch (event.outcome) {
        case 'stored': {
          assertPageCounts(event.listed, event.stored)
          return {
            finish: { v: 1, type: 'pages', outcome: 'stored', listed: event.listed, stored: event.stored },
            pagesCount: event.stored,
            pagesListed: event.listed
          }
        }
        case 'skipped': {
          const finish = {
            v: 1 as const,
            type: 'pages' as const,
            outcome: 'skipped' as const,
            reason: event.reason,
            ...(event.availableChapterId ? { availableChapterId: event.availableChapterId } : {}),
            ...(event.messageSourceId ? { messageSourceId: event.messageSourceId } : {}),
            ...(event.chapterSourceId ? { chapterSourceId: event.chapterSourceId } : {})
          }
          switch (event.reason) {
            case 'duplicate':
              return {
                finish,
                skippedDuplicate: true,
                ...(event.availableChapterId ? { availableChapterId: event.availableChapterId } : {})
              }
            case 'concurrent':
              return { finish, skippedConcurrent: true }
            case 'stale-source':
              return {
                finish,
                skippedStaleSource: true,
                ...(event.messageSourceId ? { messageSourceId: event.messageSourceId } : {}),
                ...(event.chapterSourceId ? { chapterSourceId: event.chapterSourceId } : {})
              }
            default: {
              const _exhaustive: never = event.reason
              throw new Error(`Unhandled skip reason: ${String(_exhaustive)}`)
            }
          }
        }
        default: {
          const _exhaustive: never = event
          throw new Error(`Unhandled pages outcome: ${String(_exhaustive)}`)
        }
      }
    }
    case 'sync-chapters':
      return {
        finish: { v: 1, ...event },
        newChapters: event.newChapters,
        skippedDuplicates: event.skippedDuplicates ?? 0,
        downloadWaveDispatched: event.downloadWaveDispatched ?? 0,
        downloadWaveFailures: event.downloadWaveFailures ?? 0,
        ...(event.prunedDuplicates != null ? { prunedDuplicates: event.prunedDuplicates } : {})
      }
    case 'resolve-fallback':
      return {
        finish: { v: 1, ...event },
        sourcesDiscovered: event.sourcesDiscovered
      }
    default: {
      const _exhaustive: never = event
      throw new Error(`Unhandled job finish type: ${String(_exhaustive)}`)
    }
  }
}

export function readJobFinish(
  parsed: Record<string, unknown>,
  status: JobStatusForFinish
): JobFinishView {
  try {
    const event = parseFinishEnvelope(parsed.finish) ?? liftLegacy(parsed)
    if (event) {
      return formatEvent(event)
    }
    if (status === 'completed' && isPageJobType(parsed)) {
      return {
        summary: 'Completed with no recorded result',
        tone: 'unrecorded'
      }
    }
    return { summary: undefined, tone: 'none' }
  } catch {
    return { summary: undefined, tone: 'none' }
  }
}

export function jobFinishLogFields(event: JobFinishEvent): Record<string, unknown> {
  switch (event.type) {
    case 'pages': {
      switch (event.outcome) {
        case 'stored':
          return { pages: { listed: event.listed, stored: event.stored } }
        case 'skipped':
          return {
            skip: {
              reason: event.reason,
              ...(event.availableChapterId ? { availableChapterId: event.availableChapterId } : {}),
              ...(event.messageSourceId ? { messageSourceId: event.messageSourceId } : {}),
              ...(event.chapterSourceId ? { chapterSourceId: event.chapterSourceId } : {})
            }
          }
        default: {
          const _exhaustive: never = event
          throw new Error(`Unhandled pages outcome: ${String(_exhaustive)}`)
        }
      }
    }
    case 'sync-chapters':
      return {
        sync: {
          newChapters: event.newChapters,
          admitted: event.downloadWaveDispatched ?? 0,
          skippedDuplicates: event.skippedDuplicates ?? 0
        }
      }
    case 'resolve-fallback':
      return { fallback: { sourcesDiscovered: event.sourcesDiscovered } }
    default: {
      const _exhaustive: never = event
      throw new Error(`Unhandled job finish type: ${String(_exhaustive)}`)
    }
  }
}
