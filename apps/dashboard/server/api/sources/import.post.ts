import type { ImportMangaRequest, ImportMangaResponse } from '@skald-scan/shared'
import { parseLanguageList } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { prepareMangaImport } from '../../services/prepare-manga-import'
import { getDatabaseFromEvent, getStorageFromEvent, getSyncQueueFromEvent, readEventBody, requireAdminRole, useDrizzle } from '../../utils/storage'
import { dispatchSyncQueueMessage } from '../../utils/sync-queue'

export default defineEventHandler(async (event): Promise<ImportMangaResponse> => {
  requireAdminRole(event)

  const body = await readEventBody<ImportMangaRequest>(event)

  if (!body?.sourceId || typeof body.sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }
  if (!body?.sourceMangaId || typeof body.sourceMangaId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceMangaId is required' })
  }

  const languages = body.languages && body.languages.length > 0
    ? parseLanguageList(body.languages)
    : undefined

  const db = useDrizzle(event)
  const { mangaId: libraryMangaId } = await prepareMangaImport(db, {
    sourceId: body.sourceId,
    sourceMangaId: body.sourceMangaId,
    title: body.title,
    coverUrl: body.coverUrl,
    status: body.status,
    languages
  })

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
        sourceMangaId: body.sourceMangaId,
        libraryMangaId,
        ...(languages ? { languages } : {})
      }
    )
  } catch (error) {
    console.error(JSON.stringify({
      level: 'error',
      message: 'Import side job failed',
      mangaId: libraryMangaId,
      sourceId: body.sourceId,
      error: error instanceof Error ? error.message : String(error)
    }))
  }

  return { jobId, mangaId: libraryMangaId, asyncImport: true }
})
