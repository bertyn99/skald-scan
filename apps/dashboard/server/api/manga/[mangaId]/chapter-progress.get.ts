import { defineEventHandler } from 'h3'

import { listExistingChaptersByIds } from '../../../queries/chapters'
import {
  getValidatedQuery,
  requireAdminRole,
  requireEventParam,
  useDrizzle
} from '../../../utils/storage'
import { chapterProgressQuerySchema } from '../../../schemas/query'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const query = await getValidatedQuery(event, chapterProgressQuerySchema)
  const db = useDrizzle(event)
  const rows = await listExistingChaptersByIds(db, mangaId, query.ids)

  return {
    items: rows.map(row => ({
      id: row.id,
      chapterNumber: row.chapterNumber,
      status: row.status,
      pagesCount: row.pagesCount,
      language: row.language
    }))
  }
})
