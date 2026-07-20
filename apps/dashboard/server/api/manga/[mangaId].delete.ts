import { manga } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  readEventParam,
  requireAdminRole,
  softDeleteMangaChapters,
  useDrizzle
} from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)
  const storage = getStorageFromEvent(event)
  const dbBinding = getDatabaseFromEvent(event)

  const result = await db.update(manga)
    .set({ deletedAt: new Date() })
    .where(eq(manga.id, mangaId))
    .run()

  if (!result.success) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to delete manga' })
  }

  const { chapterIds } = await softDeleteMangaChapters({ STORAGE: storage, DB: dbBinding }, [mangaId])

  return { deleted: true, mangaId, chaptersRemoved: chapterIds.length }
})
