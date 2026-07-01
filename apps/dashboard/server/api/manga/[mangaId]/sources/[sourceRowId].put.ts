import { mangaSources } from '@skald-scan/shared'
import { and, asc, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { useDrizzle, readEventBody, readEventParam, requireAdminRole } from '../../../../utils/storage'


interface UpdateSourceSettingsBody {
  syncPriority?: number | null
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

  if (body.syncPriority === undefined && body.autoSyncEnabled === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'At least one of syncPriority or autoSyncEnabled is required' })
  }

  const db = useDrizzle(event)

  const existing = await db.select({ id: mangaSources.id })
    .from(mangaSources)
    .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    .get()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Source row not found' })
  }

  if (body.syncPriority !== undefined) {
    // Setting syncPriority on this row; reorder all others.
    if (body.syncPriority !== null) {
      const siblings = await db.select({ id: mangaSources.id, syncPriority: mangaSources.syncPriority })
        .from(mangaSources)
        .where(eq(mangaSources.mangaId, mangaId))
        .orderBy(asc(mangaSources.syncPriority))
        .all()

      // Build the new priority list.
      const others = siblings.filter(r => r.id !== sourceRowId)
      let rank = 0
      for (const s of others) {
        if (rank === body.syncPriority) rank++
        if (s.syncPriority !== rank) {
          await db.update(mangaSources)
            .set({ syncPriority: rank })
            .where(eq(mangaSources.id, s.id))
        }
        rank++
      }
      // Insert this row at the target position.
      await db.update(mangaSources)
        .set({ syncPriority: body.syncPriority })
        .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    } else {
      // Disable sync for this row.
      await db.update(mangaSources)
        .set({ syncPriority: null })
        .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
    }
  }

  if (body.autoSyncEnabled !== undefined) {
    await db.update(mangaSources)
      .set({ autoSyncEnabled: body.autoSyncEnabled })
      .where(and(eq(mangaSources.id, sourceRowId), eq(mangaSources.mangaId, mangaId)))
  }

  return { success: true }
})
