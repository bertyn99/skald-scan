import type { SetMangaLanguagesRequest } from '@skald-scan/shared'
import { manga, mangaSources, parseLanguageList, SyncStatus } from '@skald-scan/shared'
import { and, eq, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { getPrimarySourceRow, useDrizzle, readEventParam, readEventBody, requireAdminRole } from '../../../utils/storage'
import { logger } from '../../../utils/logger'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)
  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const body = await readEventBody<SetMangaLanguagesRequest>(event)
  if (!body || !Array.isArray(body.languages)) {
    throw createError({ statusCode: 400, statusMessage: 'languages must be an array' })
  }

  // Validate + dedupe against the Language enum; falls back to defaults if empty.
  const languages = parseLanguageList(body.languages)
  const languagesJson = JSON.stringify(languages)

  const db = useDrizzle(event)

  // Ensure manga exists and is not deleted.
  const target = await db.select({ id: manga.id })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()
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

  await db.update(mangaSources)
    .set({
      languages: languagesJson,
      syncStatus: SyncStatus.Syncing,
      lastError: null
    })
    .where(eq(mangaSources.id, sourceRow.id))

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
    await db.update(mangaSources)
      .set({
        languages: oldLanguages,
        syncStatus: oldSyncStatus
      })
      .where(eq(mangaSources.id, sourceRow.id))
    throw createError({ statusCode: 500, statusMessage: 'Failed to queue sync job' })
  }

  return { mangaId, languages, sourceId: sourceRow.sourceId }
})
