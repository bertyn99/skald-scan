import { defineEventHandler } from 'h3'

import {
  getCloudflareStorageEnv,
  reconcileOrphanedChaptersForDeletedManga,
  requireAdminRole
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const env = getCloudflareStorageEnv(event)
  const result = await reconcileOrphanedChaptersForDeletedManga(env)

  return {
    mangaCount: result.mangaIds.length,
    chapterCount: result.chapterIds.length
  }
})
