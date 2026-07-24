import { chapters, ChapterStatus, normalizeChapterTitle } from '@skald-scan/shared'
import { and, eq, inArray } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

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

/**
 * Mark Processing (empty) chapter clones as Unavailable when another source
 * already has the same chapterNumber+language Available.
 * Also rewrites remaining titles to the canonical `Chapter N` form.
 */
export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const rows = await db.select({
    id: chapters.id,
    title: chapters.title,
    chapterNumber: chapters.chapterNumber,
    language: chapters.language,
    status: chapters.status,
    pagesCount: chapters.pagesCount,
    sourceId: chapters.sourceId
  })
    .from(chapters)
    .where(eq(chapters.mangaId, mangaId))
    .all()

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
      const chunk = pruneIds.slice(i, i + 50)
      await db.update(chapters)
        .set({ status: ChapterStatus.Unavailable })
        .where(and(
          eq(chapters.mangaId, mangaId),
          inArray(chapters.id, chunk)
        ))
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

    await db.update(chapters)
      .set({ title: normalized })
      .where(eq(chapters.id, row.id))
    titlesNormalized++
  }

  return { pruned: pruneIds.length, titlesNormalized }
})
