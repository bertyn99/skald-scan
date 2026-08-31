import { defineEventHandler, setResponseHeader } from 'h3'

import {
  batchEngagementStatus,
  parseEngagementMangaIds
} from '../../services/engagement/likes'
import {
  getValidatedQuery,
  requireAuthenticatedSession,
  useDrizzle
} from '../../utils/storage'
import { engagementQuerySchema } from '../../schemas/query'

const MAX_BATCH = 50

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const query = await getValidatedQuery(event, engagementQuerySchema)
  const raw = typeof query.mangaIds === 'string'
    ? query.mangaIds
    : Array.isArray(query.mangaIds)
      ? query.mangaIds.join(',')
      : ''

  const mangaIds = parseEngagementMangaIds(raw, MAX_BATCH)
  if (mangaIds.length === 0) {
    return { items: [] }
  }

  const userId = event.context.authSession!.user!.id
  const db = useDrizzle(event)
  return batchEngagementStatus(db, userId, mangaIds)
})
