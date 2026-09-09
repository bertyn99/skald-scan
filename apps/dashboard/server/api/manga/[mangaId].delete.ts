import { createError, defineEventHandler } from 'h3'

import { softDeleteManga } from '../../queries/manga'
import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  readEventParam,
  requireAdminRole,
  softDeleteMangaChapters,
  useDrizzle
} from '../../utils/storage'
import { invalidateCatalogListCache, invalidateEngagementCaches } from '../../utils/nitro-cache'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)
  const storage = getStorageFromEvent(event)
  const dbBinding = getDatabaseFromEvent(event)

  const result = await softDeleteManga(db, mangaId)

  if (!result.success) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to delete manga' })
  }

  const { chapterIds } = await softDeleteMangaChapters({ STORAGE: storage, DB: dbBinding }, [mangaId])
  await invalidateCatalogListCache()
  await invalidateEngagementCaches()

  return { deleted: true, mangaId, chaptersRemoved: chapterIds.length }
})
