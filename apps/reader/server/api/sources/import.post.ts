import type { ImportMangaRequest, ImportMangaResponse } from '@skald-scan/shared'
import { createError, defineEventHandler, getHeader, readBody } from 'h3'

export default defineEventHandler(async (event): Promise<ImportMangaResponse> => {
  const config = useRuntimeConfig()
  const authorization = getHeader(event, 'authorization')

  if (!authorization) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required to import manga' })
  }

  const body = await readBody<ImportMangaRequest>(event)

  if (!body?.sourceId || typeof body.sourceId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceId is required' })
  }
  if (!body?.sourceMangaId || typeof body.sourceMangaId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'sourceMangaId is required' })
  }

  try {
    return await $fetch<ImportMangaResponse>(`${config.public.dashboardUrl}/api/sources/import`, {
      method: 'POST',
      headers: { authorization },
      body: {
        sourceId: body.sourceId,
        sourceMangaId: body.sourceMangaId,
        ...(body.title ? { title: body.title } : {}),
        ...(body.coverUrl ? { coverUrl: body.coverUrl } : {}),
        ...(body.status ? { status: body.status } : {}),
        ...(body.languages ? { languages: body.languages } : {})
      }
    })
  } catch (error) {
    throw createError({
      statusCode: 502,
      statusMessage: `Import failed: ${error instanceof Error ? error.message : String(error)}`
    })
  }
})
