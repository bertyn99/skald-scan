import { ChapterStatus, normalizeChapterTitle } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  deleteChaptersByIds,
  listChaptersForPrune,
  updateChapterById
} from '../../../queries/chapters'
import { collectDuplicateChapterIdsToPrune } from '../../../utils/chapter-dedupe'
import {
  purgeChapterStorage,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const rows = await listChaptersForPrune(db, mangaId)
  const pruneIds = collectDuplicateChapterIdsToPrune(rows)

  if (pruneIds.length > 0) {
    await purgeChapterStorage(getSyncQueueRuntimeEnvFromEvent(event), pruneIds)
    for (let i = 0; i < pruneIds.length; i += 50) {
      await deleteChaptersByIds(db, mangaId, pruneIds.slice(i, i + 50))
    }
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
