import { createError, defineEventHandler } from 'h3'

import {
  findSourceRowForManga,
  listSourcePrioritiesForManga,
  updateSourceRowById
} from '../../../../queries/sources'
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

  const existing = await findSourceRowForManga(db, mangaId, sourceRowId)

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Source row not found' })
  }

  if (body.syncPriority !== undefined) {
    if (body.syncPriority !== null) {
      const siblings = await listSourcePrioritiesForManga(db, mangaId)

      const others = siblings.filter(r => r.id !== sourceRowId)
      let rank = 0
      for (const s of others) {
        if (rank === body.syncPriority) rank++
        if (s.syncPriority !== rank) {
          await updateSourceRowById(db, s.id, { syncPriority: rank })
        }
        rank++
      }
      await updateSourceRowById(db, sourceRowId, { syncPriority: body.syncPriority }, mangaId)
    } else {
      await updateSourceRowById(db, sourceRowId, { syncPriority: null }, mangaId)
    }
  }

  if (body.autoSyncEnabled !== undefined) {
    await updateSourceRowById(db, sourceRowId, { autoSyncEnabled: body.autoSyncEnabled }, mangaId)
  }

  return { success: true }
})
