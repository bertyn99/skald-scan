import { ChapterStatus } from '@skald-scan/shared'

import type { ChapterPruneRow } from '../queries/chapters'
import { chapterSlotKey } from './chapter-slot'

export type SourceChapterCandidate = {
  pagesCount: number
  isUnavailable: boolean
}

export type SlotSourceChapter = SourceChapterCandidate & {
  chapterNumber: number
  language?: string | null
}

export function rankChapterForSlotKeep(row: {
  status: string | null
  pagesCount: number | null
}): number {
  const hasPages = (row.pagesCount ?? 0) > 0
  const statusScore = (() => {
    switch (row.status) {
      case ChapterStatus.Available: return hasPages ? 4 : 0
      case ChapterStatus.Processing: return 3
      case ChapterStatus.Pending: return 2
      case ChapterStatus.Unavailable: return 1
      default: return 0
    }
  })()

  return statusScore * 1_000_000 + (row.pagesCount ?? 0)
}

export function pickPreferredSourceChapter<T extends SourceChapterCandidate>(
  candidates: T[]
): T {
  return [...candidates].sort((a, b) => {
    if (a.isUnavailable !== b.isUnavailable) {
      return a.isUnavailable ? 1 : -1
    }
    return (b.pagesCount ?? 0) - (a.pagesCount ?? 0)
  })[0]!
}

/** Keep one listing chapter per number+language (MangaDex scanlation clones). */
export function selectPreferredSourceChaptersBySlot<T extends SlotSourceChapter>(
  chapters: T[]
): T[] {
  const bySlot = new Map<string, T[]>()
  for (const chapter of chapters) {
    if (!Number.isFinite(chapter.chapterNumber)) continue
    const key = chapterSlotKey(chapter.chapterNumber, chapter.language)
    const list = bySlot.get(key) ?? []
    list.push(chapter)
    bySlot.set(key, list)
  }

  return [...bySlot.values()].map(pickPreferredSourceChapter)
}

export function collectDuplicateChapterIdsToPrune(rows: ChapterPruneRow[]): string[] {
  const availableKeys = new Set(
    rows
      .filter(r => r.status === ChapterStatus.Available && (r.pagesCount ?? 0) > 0)
      .map(r => chapterSlotKey(r.chapterNumber, r.language))
  )

  const bySlot = new Map<string, ChapterPruneRow[]>()
  for (const row of rows) {
    const key = chapterSlotKey(row.chapterNumber, row.language)
    const list = bySlot.get(key) ?? []
    list.push(row)
    bySlot.set(key, list)
  }

  const pruneIds: string[] = []

  for (const [key, slotRows] of bySlot) {
    if (slotRows.length <= 1) continue

    if (availableKeys.has(key)) {
      const keep = slotRows.find(r =>
        r.status === ChapterStatus.Available && (r.pagesCount ?? 0) > 0
      )
      for (const row of slotRows) {
        if (row.id !== keep?.id) pruneIds.push(row.id)
      }
      continue
    }

    const sorted = [...slotRows].sort(
      (a, b) => rankChapterForSlotKeep(b) - rankChapterForSlotKeep(a)
    )
    for (const row of sorted.slice(1)) {
      pruneIds.push(row.id)
    }
  }

  return pruneIds
}
