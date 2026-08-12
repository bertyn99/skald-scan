import { collections, CollectionKind, LIBRARY_COLLECTION_NAME } from '@skald-scan/shared'
import { and, eq, or } from 'drizzle-orm'

import type { DrizzleD1Database } from './drizzle'

export async function ensureUserLibraryCollection(
  db: DrizzleD1Database,
  userId: string
): Promise<string> {
  const existing = await db.select({ id: collections.id })
    .from(collections)
    .where(and(
      eq(collections.userId, userId),
      or(
        eq(collections.kind, CollectionKind.Library),
        eq(collections.name, LIBRARY_COLLECTION_NAME)
      )
    ))
    .get()

  if (existing) {
    return existing.id
  }

  const id = crypto.randomUUID()
  await db.insert(collections).values({
    id,
    userId,
    name: LIBRARY_COLLECTION_NAME,
    kind: CollectionKind.Library,
    description: 'Manga you saved to your Library'
  })

  return id
}
