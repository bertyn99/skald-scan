import { defineEventHandler, setResponseHeader } from 'h3'
import { sql } from 'drizzle-orm'

import { useDrizzle } from '../../utils/storage'

const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'

export default defineEventHandler(async (event) => {
  const db = useDrizzle(event)

  const rows = await db.select({
    genre: sql<string>`min(trim(value))`.as('genre')
  })
    .from(sql`(
      SELECT trim(json_each.value) AS value
      FROM manga, json_each(coalesce(manga.tags, '[]'))
      WHERE manga.deleted_at IS NULL
        AND trim(json_each.value) != ''
      UNION
      SELECT trim(json_each.value) AS value
      FROM manga_translations
      INNER JOIN manga ON manga.id = manga_translations.manga_id
      , json_each(coalesce(manga_translations.tags, '[]'))
      WHERE manga.deleted_at IS NULL
        AND trim(json_each.value) != ''
    ) AS tag_values`)
    .groupBy(sql`lower(trim(value))`)
    .orderBy(sql`lower(trim(value))`)
    .all()

  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)

  return {
    genres: rows
      .map(row => row.genre)
      .filter((name): name is string => Boolean(name))
  }
})
