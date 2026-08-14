import { createError, defineEventHandler } from 'h3'

import { listMangaShelfRows } from '../../queries/manga'
import { listUserBookshelfProgress } from '../../queries/progress'
import { useDrizzle, requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const db = useDrizzle(event)

  const rows = await listUserBookshelfProgress(db, userId)

  const mangaIds = [...new Set(rows.map(r => r.mangaId))]
  if (mangaIds.length === 0) {
    return { items: [] }
  }

  const mangaRows = await listMangaShelfRows(db, mangaIds)

  const mangaMap = new Map(mangaRows.map(m => [m.id, m]))
  const latestByManga = new Map<string, typeof rows[number]>()

  for (const row of rows) {
    if (!latestByManga.has(row.mangaId)) {
      latestByManga.set(row.mangaId, row)
    }
  }

  const items = [...latestByManga.values()].map((row) => {
    const m = mangaMap.get(row.mangaId)
    return {
      mangaId: row.mangaId,
      title: m?.title ?? 'Unknown',
      coverUrl: m?.coverUrl ?? null,
      status: m?.status ?? 'ongoing',
      chapterId: row.chapterId,
      chapterNumber: row.chapterNumber,
      lastPageRead: row.lastPageRead,
      lastReadAt: row.lastReadAt ?? 0,
      scrollPosition: row.scrollPosition,
      read: row.read,
      updatedAt: row.updatedAt
    }
  })

  return { items }
})
