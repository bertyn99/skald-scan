import { collections, FAVORITES_COLLECTION_NAME } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'

import type { DrizzleD1Database } from './drizzle'

export async function ensureUserFavoritesCollection(
  db: DrizzleD1Database,
  userId: string
): Promise<string> {
  const existing = await db.select({ id: collections.id })
    .from(collections)
    .where(and(
      eq(collections.userId, userId),
      eq(collections.name, FAVORITES_COLLECTION_NAME)
    ))
    .get()

  if (existing) {
    return existing.id
  }

  const id = crypto.randomUUID()
  await db.insert(collections).values({
    id,
    userId,
    name: FAVORITES_COLLECTION_NAME,
    description: 'Manga you saved to your library'
  })

  return id
}
