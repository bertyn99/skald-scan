import { ChapterStatus, ProcessedJobStatus, processedJobs } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'

import { updateChapterById } from '../queries/chapters.ts'
import { listMangaSourceSummaries } from '../queries/sources.ts'
import { chapterSlotKey } from './chapter-slot.ts'
import { type D1Binding, useDrizzle } from './drizzle.ts'
import { log } from './logger.ts'
import { getSources, isContentSource } from './sources.ts'

export type SlotFailoverLink = {
  sourceId: string
  sourceMangaId: string | null
  syncPriority: number | null
}

export type SlotFailoverRemoteChapter = {
  id: string
  chapterNumber: number
  language: string
  isUnavailable: boolean
}

export function orderSlotFailoverSources(input: {
  linked: SlotFailoverLink[]
  currentSourceId: string
  excludedSourceIds?: ReadonlySet<string>
  isContentSource: (sourceId: string) => boolean
}): SlotFailoverLink[] {
  return input.linked
    .filter((row) => {
      if (row.sourceId === input.currentSourceId) return false
      if (input.excludedSourceIds?.has(row.sourceId)) return false
      if (!input.isContentSource(row.sourceId)) return false
      if (!row.sourceMangaId) return false
      return true
    })
    .sort((a, b) => {
      if (a.syncPriority == null && b.syncPriority == null) {
        return a.sourceId.localeCompare(b.sourceId)
      }
      if (a.syncPriority == null) return 1
      if (b.syncPriority == null) return -1
      if (a.syncPriority !== b.syncPriority) {
        return a.syncPriority - b.syncPriority
      }
      return a.sourceId.localeCompare(b.sourceId)
    })
}

export function matchRemoteChapterForSlot(
  chapters: readonly SlotFailoverRemoteChapter[],
  chapterNumber: number,
  language: string | null | undefined
): { sourceChapterId: string } | null {
  const key = chapterSlotKey(chapterNumber, language)
  const match = chapters.find(ch =>
    chapterSlotKey(ch.chapterNumber, ch.language) === key
  )
  if (!match || match.isUnavailable) {
    return null
  }
  return { sourceChapterId: match.id }
}

export type SlotFailoverResult =
  | {
    switched: true
    fromSourceId: string
    toSourceId: string
    sourceChapterId: string
  }
  | { switched: false }

export type SlotFailoverEnv = {
  DB: D1Binding
}

export async function trySlotFailover(
  env: SlotFailoverEnv,
  input: {
    mangaId: string
    chapterId: string
    chapterNumber: number
    language: string | null | undefined
    currentSourceId: string
  }
): Promise<SlotFailoverResult> {
  try {
    return await runSlotFailover(env, input)
  } catch (error) {
    log.warn({
      action: 'slot-failover-aborted',
      mangaId: input.mangaId,
      chapterId: input.chapterId,
      currentSourceId: input.currentSourceId,
      error: String(error)
    })
    return { switched: false }
  }
}

async function runSlotFailover(
  env: SlotFailoverEnv,
  input: {
    mangaId: string
    chapterId: string
    chapterNumber: number
    language: string | null | undefined
    currentSourceId: string
  }
): Promise<SlotFailoverResult> {
  const db = useDrizzle(env.DB)
  const linked = await listMangaSourceSummaries(db, input.mangaId)
  const failedJobs = await db.select({ metadata: processedJobs.metadata })
    .from(processedJobs)
    .where(and(
      eq(processedJobs.chapterId, input.chapterId),
      eq(processedJobs.status, ProcessedJobStatus.Failed)
    ))
    .all()
  const excludedSourceIds = new Set<string>([input.currentSourceId])
  for (const job of failedJobs) {
    if (!job.metadata) continue
    try {
      const parsed = JSON.parse(job.metadata) as { sourceId?: unknown }
      if (typeof parsed.sourceId === 'string' && parsed.sourceId) {
        excludedSourceIds.add(parsed.sourceId)
      }
    } catch {
      // Ignore non-JSON metadata
    }
  }
  const ordered = orderSlotFailoverSources({
    linked,
    currentSourceId: input.currentSourceId,
    excludedSourceIds,
    isContentSource
  })

  const language = (input.language ?? 'en').toLowerCase()

  for (const source of ordered) {
    const listingId = source.sourceMangaId
    if (!listingId) {
      continue
    }

    try {
      const { data } = await getSources().listing({
        sourceId: source.sourceId,
        listingId
      }).chapters({
        language: [language],
        includeUnavailable: true
      })

      const match = matchRemoteChapterForSlot(
        data,
        input.chapterNumber,
        language
      )
      if (!match) {
        continue
      }

      await updateChapterById(db, input.chapterId, {
        sourceId: source.sourceId,
        sourceChapterId: match.sourceChapterId,
        pagesCount: 0,
        status: ChapterStatus.Pending,
        downloadAttemptCount: 0,
        nextAttemptAt: null
      })

      log.info({
        action: 'slot-failover-replaced',
        mangaId: input.mangaId,
        chapterId: input.chapterId,
        chapterNumber: input.chapterNumber,
        language,
        fromSourceId: input.currentSourceId,
        toSourceId: source.sourceId,
        sourceChapterId: match.sourceChapterId
      })

      return {
        switched: true,
        fromSourceId: input.currentSourceId,
        toSourceId: source.sourceId,
        sourceChapterId: match.sourceChapterId
      }
    } catch (error) {
      log.warn({
        action: 'slot-failover-skip-source',
        mangaId: input.mangaId,
        chapterId: input.chapterId,
        sourceId: source.sourceId,
        error: String(error)
      })
    }
  }

  return { switched: false }
}
