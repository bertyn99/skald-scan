import { ChapterStatus, normalizeChapterTitle } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  listChaptersForPrune,
  markChaptersUnavailable,
  updateChapterById
} from '../../../queries/chapters'
import {
  purgeChapterStorage,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

function chapterLangKey(chapterNumber: number, language: string | null | undefined): string {
  return `${chapterNumber}:${(language ?? 'en').toLowerCase()}`
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const rows = await listChaptersForPrune(db, mangaId)

  const availableKeys = new Set(
    rows
      .filter(r => r.status === ChapterStatus.Available && (r.pagesCount ?? 0) > 0)
      .map(r => chapterLangKey(r.chapterNumber, r.language))
  )

  const pruneIds = rows
    .filter(r =>
      availableKeys.has(chapterLangKey(r.chapterNumber, r.language))
      && (
        r.status === ChapterStatus.Processing
        || (r.status === ChapterStatus.Available && (r.pagesCount ?? 0) === 0)
      )
    )
    .map(r => r.id)

  if (pruneIds.length > 0) {
    for (let i = 0; i < pruneIds.length; i += 50) {
      await markChaptersUnavailable(db, mangaId, pruneIds.slice(i, i + 50))
    }

    await purgeChapterStorage(getSyncQueueRuntimeEnvFromEvent(event), pruneIds)
  }

  const pruneSet = new Set(pruneIds)
  let titlesNormalized = 0

  for (const row of rows) {
    if (pruneSet.has(row.id)) continue
    if (row.status === ChapterStatus.Unavailable) continue

    const normalized = normalizeChapterTitle(row.chapterNumber, row.title)
    if (normalized === (row.title ?? '')) continue

    await updateChapterById(db, row.id, { title: normalized })
    titlesNormalized++
  }

  return { pruned: pruneIds.length, titlesNormalized }
})
