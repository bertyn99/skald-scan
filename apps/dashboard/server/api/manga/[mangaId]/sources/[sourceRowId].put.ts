import { mangaSources } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { useDrizzle, readEventBody, readEventParam, requireAdminRole } from '../../../../utils/storage'

interface UpdateSourceSettingsBody {
  isPrimary?: boolean
  autoSyncEnabled?: boolean
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const sourceRowId = readEventParam(event, 'sourceRowId')
  if (!sourceRowId) {
    throw createError({ statusCode: 400, statusMessage: 'sourceRowId is required' })
  }

  const body = await readEventBody<UpdateSourceSettingsBody>(event)

  if (body.isPrimary === undefined && body.autoSyncEnabled === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'At least one of isPrimary or autoSyncEnabled is required' })
  }

  const db = useDrizzle(event)

  const existing = await db.select({ id: mangaSources.id })
    .from(mangaSources)
    .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    .get()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Source row not found' })
  }

  if (body.isPrimary === true) {
    await db.update(mangaSources)
      .set({ isPrimary: false })
      .where(eq(mangaSources.mangaId, mangaId))

    await db.update(mangaSources)
      .set({ isPrimary: true })
      .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
  }

  if (body.autoSyncEnabled !== undefined) {
    await db.update(mangaSources)
      .set({ autoSyncEnabled: body.autoSyncEnabled })
      .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
  }

  return { success: true }
})
