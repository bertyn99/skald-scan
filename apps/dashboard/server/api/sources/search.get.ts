import { SourceError } from '@skald-scan/sources'
import { createError, defineEventHandler } from 'h3'

import { getSources } from '../../utils/sources'
import { readEventQuery, requireAdminRole } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const query = readEventQuery(event)
  const q = query.q

  if (!q || typeof q !== 'string' || q.trim().length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Query parameter "q" is required' })
  }

  const limit = typeof query.limit === 'string'
    ? Math.min(Math.max(Number.parseInt(query.limit, 10) || 5, 1), 10)
    : 5

  try {
    return await getSources().search(q, { limit })
  } catch (err) {
    if (err instanceof SourceError && err.code === 'INVALID_QUERY') {
      throw createError({ statusCode: 400, statusMessage: err.message })
    }
    throw err
  }
})
