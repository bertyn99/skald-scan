import { parseLanguageList } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { getDatabaseFromEvent, getStorageFromEvent, getSyncQueueFromEvent, readEventBody, requireAdminRole } from '../../utils/storage'
import { dispatchSyncQueueMessage } from '../../utils/sync-queue'

interface SourceImportRequest {
  sourceId: string
  mangaId: string
  languages?: string[]
}

interface SourceImportResponse {
  jobId: string
  asyncImport: true
}

export default defineEventHandler(async (event): Promise<SourceImportResponse> => {
  requireAdminRole(event)

  const body = await readEventBody<SourceImportRequest>(event)

  if (!body?.sourceId || typeof body.sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }
  if (!body?.mangaId || typeof body.mangaId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const languages = body.languages && body.languages.length > 0
    ? parseLanguageList(body.languages)
    : undefined

  const jobId = crypto.randomUUID()

  try {
    await dispatchSyncQueueMessage(
      {
        DB: getDatabaseFromEvent(event),
        STORAGE: getStorageFromEvent(event),
        SYNC_QUEUE: getSyncQueueFromEvent(event)
      },
      {
        type: 'import-manga',
        jobId,
        sourceId: body.sourceId,
        sourceMangaId: body.mangaId,
        ...(languages ? { languages } : {})
      }
    )
  } catch (error) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Import failed',
      message: error instanceof Error ? error.message : String(error)
    })
  }

  return { jobId, asyncImport: true }
})
