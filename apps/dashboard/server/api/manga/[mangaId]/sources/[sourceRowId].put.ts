import { createError, defineEventHandler } from 'h3'

import {
  findSourceRowForManga,
  listSourcePrioritiesForManga,
  updateSourceRowById
} from '../../../../queries/sources'
import { useDrizzle, readValidatedBody, requireEventParam, requireAdminRole } from '../../../../utils/storage'
import { updateSourceSettingsBodySchema } from '../../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const sourceRowId = requireEventParam(event, 'sourceRowId')
  const body = await readValidatedBody(event, updateSourceSettingsBodySchema)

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
