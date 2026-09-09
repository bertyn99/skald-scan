import { SourceError } from '@skald-scan/sources'
import { createError, defineEventHandler } from 'h3'

import { mapMangaDexSearchResults } from '../../utils/mangadex-search'
import { getSources } from '../../utils/sources'
import { getValidatedQuery, requireAdminRole } from '../../utils/storage'
import { mangaDexSearchQuerySchema } from '../../schemas/query'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const { q, limit } = await getValidatedQuery(event, mangaDexSearchQuerySchema)

  try {
    const { batches, originErrors } = await getSources().search(q, {
      limit,
      sourceIds: ['mangadex']
    })
    const mangadexError = originErrors.find(error => error.sourceId === 'mangadex')
    if (mangadexError) {
      throw createError({
        statusCode: 502,
        statusMessage: `MangaDex search failed: ${mangadexError.message}`
      })
    }
    return mapMangaDexSearchResults(batches[0]?.results ?? [])
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }
    if (error instanceof SourceError && error.code === 'INVALID_QUERY') {
      throw createError({ statusCode: 400, statusMessage: error.message })
    }
    throw createError({
      statusCode: 502,
      statusMessage: `MangaDex search failed: ${error instanceof Error ? error.message : String(error)}`
    })
  }
})
