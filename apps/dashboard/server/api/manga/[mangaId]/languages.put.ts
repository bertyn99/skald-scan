import { parseLanguageList } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { findLiveMangaId } from '../../../queries/manga'
import { updateSourceRowById } from '../../../queries/sources'
import { sourceSyncPhasePatch } from '../../../utils/source-sync-phase'

import { getPrimarySourceRow, useDrizzle, requireEventParam, readValidatedBody, requireAdminRole } from '../../../utils/storage'
import { setMangaLanguagesBodySchema } from '../../../schemas/body'
import { logger } from '../../../utils/logger'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const mangaId = requireEventParam(event, 'mangaId')
  const body = await readValidatedBody(event, setMangaLanguagesBodySchema)

  // Validate + dedupe against the Language enum; falls back to defaults if empty.
  const languages = parseLanguageList(body.languages)
  const languagesJson = JSON.stringify(languages)

  const db = useDrizzle(event)

  // Ensure manga exists and is not deleted.
  const target = await findLiveMangaId(db, mangaId)
  if (!target) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  // Update the primary source row's languages config. Re-sync that source so the
  // new language set is mirrored without waiting for the 30-min cron.
  const sourceRow = await getPrimarySourceRow(db, mangaId)
  if (!sourceRow) {
    throw createError({ statusCode: 404, statusMessage: 'No source linked to this manga' })
  }

  const oldLanguages = sourceRow.languages
  const oldSyncStatus = sourceRow.syncStatus

  await updateSourceRowById(db, sourceRow.id, {
    languages: languagesJson,
    ...sourceSyncPhasePatch({ phase: 'syncing' })
  })

  try {
    await dispatchSyncQueueMessage(
      getSyncQueueRuntimeEnvFromEvent(event),
      {
        type: 'sync-chapters',
        jobId: crypto.randomUUID(),
        mangaId,
        sourceId: sourceRow.sourceId,
        sourceMangaId: sourceRow.sourceMangaId
      }
    )
  } catch (error) {
    logger.error('Language update sync dispatch failed', {
      mangaId,
      sourceId: sourceRow.sourceId,
      error: error instanceof Error ? error.message : String(error)
    })
    await updateSourceRowById(db, sourceRow.id, {
      languages: oldLanguages,
      ...sourceSyncPhasePatch({ phase: 'restore', previousStatus: oldSyncStatus })
    })
    throw createError({ statusCode: 500, statusMessage: 'Failed to queue sync job' })
  }

  return { mangaId, languages, sourceId: sourceRow.sourceId }
})
