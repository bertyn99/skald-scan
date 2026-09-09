import { defineEventHandler } from 'h3'

import {
  generateR2UploadPresignedUrl,
  getStorageFromEvent,
  readValidatedBody,
  requireAdminRole,
  resolvePageR2KeyFromFileName
} from '../../utils/storage'
import { uploadUrlBodySchema } from '../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const { mangaId, chapterId, fileName } = await readValidatedBody(event, uploadUrlBodySchema)

  const key = resolvePageR2KeyFromFileName(mangaId, chapterId, fileName)
  const storage = getStorageFromEvent(event)
  const uploadUrl = await generateR2UploadPresignedUrl(storage, key)

  return {
    uploadUrl,
    key
  }
})
