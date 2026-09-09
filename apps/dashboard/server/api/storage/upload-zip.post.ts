import { createError, defineEventHandler, readMultipartFormData } from 'h3'

import { findChapterIdInManga } from '../../queries/chapters'

import {
  buildTempZipR2Key,
  isZipLikeFileName,
  requireAdminRole,
  useDrizzle,
  parseWithSchema,
  type ExtractZipQueueMessage
} from '../../utils/storage'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../utils/sync-queue'
import { uploadZipFieldsSchema } from '../../schemas/body'

const MAX_ZIP_BYTES = 100 * 1024 * 1024

const textDecoder = new TextDecoder()

/** Extracts a UTF-8 string field from multipart form data parts. */
function getFormField(
  parts: NonNullable<Awaited<ReturnType<typeof readMultipartFormData>>>,
  name: string
): string | undefined {
  const part = parts.find(p => p.name === name)
  if (!part?.data) return undefined
  return textDecoder.decode(part.data).trim()
}

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const formData = await readMultipartFormData(event)
  if (!formData) {
    throw createError({
      statusCode: 400,
      statusMessage: 'multipart/form-data body required'
    })
  }

  const mangaIdRaw = getFormField(formData, 'mangaId')
  const chapterIdRaw = getFormField(formData, 'chapterId')
  const fileNameRaw = getFormField(formData, 'fileName') ?? 'archive.zip'
  const { mangaId, chapterId, fileName } = parseWithSchema(
    uploadZipFieldsSchema,
    { mangaId: mangaIdRaw, chapterId: chapterIdRaw, fileName: fileNameRaw },
    'mangaId, chapterId, and file are required'
  )
  const filePart = formData.find(part => part.name === 'file')
  const fileData = filePart?.data

  if (!fileData) {
    throw createError({
      statusCode: 400,
      statusMessage: 'mangaId, chapterId, and file are required'
    })
  }

  if (!isZipLikeFileName(fileName)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'fileName must end with .zip or .cbz'
    })
  }

  if (fileData.byteLength > MAX_ZIP_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: `Archive exceeds maximum size of ${MAX_ZIP_BYTES} bytes`
    })
  }

  const db = useDrizzle(event)
  const chapter = await findChapterIdInManga(db, mangaId, chapterId)

  if (!chapter) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Chapter does not belong to manga'
    })
  }

  const jobId = crypto.randomUUID()
  const tempR2Key = buildTempZipR2Key(jobId)
  const queueEnv = getSyncQueueRuntimeEnvFromEvent(event)

  await queueEnv.STORAGE.put(tempR2Key, fileData, {
    httpMetadata: {
      contentType: 'application/zip',
      cacheControl: 'private, max-age=0, no-store'
    },
    customMetadata: {
      mangaId,
      chapterId,
      originalFileName: fileName
    }
  })

  const queueMessage: ExtractZipQueueMessage = {
    type: 'extract-zip',
    jobId,
    mangaId,
    chapterId,
    tempR2Key
  }

  await dispatchSyncQueueMessage(queueEnv, queueMessage)

  return {
    queued: true,
    jobId,
    tempR2Key
  }
})
