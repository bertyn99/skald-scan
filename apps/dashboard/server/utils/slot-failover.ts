import { ChapterStatus } from '@skald-scan/shared'

import { updateChapterById } from '../queries/chapters'
import { listMangaSourceSummaries } from '../queries/sources'
import { chapterSlotKey } from './chapter-slot'
import { type D1Binding, useDrizzle } from './drizzle'
import { logger } from './logger'
import { getSources, isContentSource } from './sources'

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
  isContentSource: (sourceId: string) => boolean
}): SlotFailoverLink[] {
  return input.linked
    .filter((row) => {
      if (row.sourceId === input.currentSourceId) return false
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
    logger.warn('Slot failover aborted; Chapter will retry or become Unavailable', {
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
  const ordered = orderSlotFailoverSources({
    linked,
    currentSourceId: input.currentSourceId,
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

      logger.info('Slot failover replaced Chapter provenance', {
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
      logger.warn('Slot failover skipped a linked Source', {
        mangaId: input.mangaId,
        chapterId: input.chapterId,
        sourceId: source.sourceId,
        error: String(error)
      })
    }
  }

  return { switched: false }
}
