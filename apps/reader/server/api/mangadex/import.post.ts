import type { TriggerImportRequest, TriggerImportResponse } from '@skald-scan/shared'
import { createError, defineEventHandler, getHeader, readBody } from 'h3'

export default defineEventHandler(async (event): Promise<TriggerImportResponse> => {
  const config = useRuntimeConfig()
  const authorization = getHeader(event, 'authorization')

  if (!authorization) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required to import manga' })
  }

  const body = await readBody<TriggerImportRequest>(event)

  if (!body?.mangaDexId || typeof body.mangaDexId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'mangaDexId is required' })
  }

  try {
    return await $fetch<TriggerImportResponse>(`${config.public.dashboardUrl}/api/mangadex/import`, {
      method: 'POST',
      headers: { authorization },
      body: {
        mangaDexId: body.mangaDexId,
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
