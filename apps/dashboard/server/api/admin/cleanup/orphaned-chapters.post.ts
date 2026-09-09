import { defineEventHandler } from 'h3'

import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  reconcileOrphanedChaptersForDeletedManga,
  requireAdminRole
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const storage = getStorageFromEvent(event)
  const dbBinding = getDatabaseFromEvent(event)
  const result = await reconcileOrphanedChaptersForDeletedManga({ STORAGE: storage, DB: dbBinding })

  return {
    mangaCount: result.mangaIds.length,
    chapterCount: result.chapterIds.length
  }
})
