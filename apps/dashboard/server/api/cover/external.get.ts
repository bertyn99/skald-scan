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
import { getValidatedQuery } from '../../utils/storage'
import { externalCoverQuerySchema } from '../../schemas/query'

export default defineEventHandler(async (event) => {
  const { url: rawUrl } = await getValidatedQuery(event, externalCoverQuerySchema)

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

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().startsWith('image/')) {
    throw createError({ statusCode: 502, statusMessage: 'Upstream did not return an image' })
  }

  const contentLength = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(contentLength) && contentLength > 10 * 1024 * 1024) {
    throw createError({ statusCode: 502, statusMessage: 'Cover image too large' })
  }

  return new Response(response.body, {
    status: 200,
    headers: externalCoverResponseHeaders(
      contentType,
      coverUrl,
      'preview'
    )
  })
})
