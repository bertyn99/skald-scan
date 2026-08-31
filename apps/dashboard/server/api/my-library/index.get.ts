import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { ensureUserLibraryCollection, listUserLibraryManga } from '../../queries/library'
import {
  parseCatalogListSort
} from '../../utils/catalog-list'
import { resolveResponseLanguage } from '../../utils/language'
import { useDrizzle, getValidatedQuery, requireAuthenticatedSession } from '../../utils/storage'
import { libraryListQuerySchema } from '../../schemas/query'

const CACHE_CONTROL = 'private, no-store'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const query = await getValidatedQuery(event, libraryListQuerySchema)
  const sort = parseCatalogListSort(query.sort)

  const db = useDrizzle(event)
  const collectionId = await ensureUserLibraryCollection(db, userId)
  const { language: resolvedLang } = resolveResponseLanguage(event)

  const rows = await listUserLibraryManga(db, collectionId, resolvedLang, sort)

  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
  setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')

  const total = rows.length > 0 ? Number(rows[0]?.total ?? 0) : 0

  return {
    manga: rows.map(({ total: _t, updatedAt, ...row }) => ({
      id: row.id,
      title: row.title,
      coverUrl: row.coverUrl ?? null,
      status: row.status,
      chapterCount: Number(row.chapterCount) || 0,
      updatedAt: updatedAt instanceof Date ? updatedAt.getTime() : Number(updatedAt ?? 0),
      resolvedLanguage: resolvedLang
    })),
    total,
    resolvedLanguage: resolvedLang
  }
})
