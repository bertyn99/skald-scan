import { createError, defineEventHandler, getQuery } from 'h3'

export interface MangaDexSearchItem {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  author: string | null
  status: string | null
  tags: string[]
}

export default defineEventHandler(async (event): Promise<MangaDexSearchItem[]> => {
  const config = useRuntimeConfig()
  const query = getQuery(event)
  const q = query.q

  if (!q || typeof q !== 'string' || q.trim().length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Query parameter "q" is required' })
  }

  const limit = typeof query.limit === 'string' && query.limit ? query.limit : '20'

  try {
    return await $fetch<MangaDexSearchItem[]>(`${config.public.dashboardUrl}/api/mangadex/search`, {
      params: { q, limit }
    })
  } catch (error) {
    throw createError({
      statusCode: 502,
      statusMessage: `MangaDex search failed: ${error instanceof Error ? error.message : String(error)}`
    })
  }
})
