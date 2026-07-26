import { createError } from 'h3'

import { getEngageableMangaRow } from '../queries/engagement'
import type { DrizzleD1Database } from './drizzle'

export async function assertEngageableManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<void> {
  const row = await getEngageableMangaRow(db, mangaId)

  if (!row || !row.published || row.mergedIntoId) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }
}
