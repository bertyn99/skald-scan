import { createError, defineEventHandler } from 'h3'

import {
  externalCoverNegativeResponseHeaders,
  externalCoverResponseHeaders,
  fetchExternalCover
} from '../../utils/cover'
import {
  isAllowedExternalCoverUrl,
  normalizeExternalCoverUrl
} from '../../utils/media-ssrf'
import { readEventQuery } from '../../utils/storage'

export default defineEventHandler(async (event) => {
  const query = readEventQuery(event)
  const rawUrl = typeof query.url === 'string' ? query.url : null
  if (!rawUrl) {
    throw createError({ statusCode: 400, statusMessage: 'url query parameter is required' })
  }

  const coverUrl = normalizeExternalCoverUrl(rawUrl)
  if (!coverUrl || !isAllowedExternalCoverUrl(coverUrl)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid cover URL' })
  }

  const response = await fetchExternalCover(coverUrl, 'preview')
  if (!response.ok) {
    if (response.status === 404 || response.status === 403) {
      return new Response(null, {
        status: 404,
        headers: externalCoverNegativeResponseHeaders()
      })
    }

    throw createError({ statusCode: 404, statusMessage: 'Cover image not found' })
  }

  return new Response(response.body, {
    status: 200,
    headers: externalCoverResponseHeaders(
      response.headers.get('content-type') ?? 'image/jpeg',
      coverUrl,
      'preview'
    )
  })
})
