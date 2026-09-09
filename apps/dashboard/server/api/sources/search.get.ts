import { SourceError } from '@skald-scan/sources'
import { createError, defineEventHandler } from 'h3'

import { getSources } from '../../utils/sources'
import { getValidatedQuery, requireAdminRole } from '../../utils/storage'
import { sourceSearchQuerySchema } from '../../schemas/query'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const { q, limit } = await getValidatedQuery(event, sourceSearchQuerySchema)

  try {
    return await getSources().search(q, { limit })
  } catch (err) {
    if (err instanceof SourceError && err.code === 'INVALID_QUERY') {
      throw createError({ statusCode: 400, statusMessage: err.message })
    }
    throw err
  }
})
