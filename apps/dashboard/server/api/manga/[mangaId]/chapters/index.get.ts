import { defineEventHandler, setResponseHeader } from 'h3'

import { listChaptersForManga } from '../../../../queries/chapters'
import { assertMangaReadable, chapterVisibilityFilters } from '../../../../utils/catalog-visibility'
import { isCatalogAdmin, useDrizzle, requireEventParam, getValidatedQuery } from '../../../../utils/storage'
import { chaptersListQuerySchema } from '../../../../schemas/query'

export default defineEventHandler(async (event) => {
  const mangaId = requireEventParam(event, 'mangaId')

  await assertMangaReadable(event, mangaId)

  const query = await getValidatedQuery(event, chaptersListQuerySchema)
  const limit = query.limit
  const offset = query.offset
  const lang = query.lang ?? ''

  const db = useDrizzle(event)
  const items = await listChaptersForManga(db, mangaId, {
    lang: lang || undefined,
    limit,
    offset,
    extraWhere: chapterVisibilityFilters(isCatalogAdmin(event))
  })

  setResponseHeader(event, 'Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600')
  if (lang) {
    setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
  }

  return { items }
})
