import {
  manga,
  mangaSources,
  normalizeMatchKey,
  pickOriginalTitle
} from '@skald-scan/shared'
import type { SourceManga } from '@skald-scan/sources'
import { and, eq, isNull } from 'drizzle-orm'

import { sourceSyncPhasePatch } from '../utils/source-sync-phase'
import type { useDrizzle } from '../utils/drizzle'
import { getSources, sourceDescriptor } from '../utils/sources'
import { dispatchSyncQueueMessage, type SyncQueueRuntimeEnv } from '../utils/sync-queue'

type DrizzleDb = ReturnType<typeof useDrizzle>

export async function linkMangaSource(
  db: DrizzleDb,
  env: SyncQueueRuntimeEnv,
  input: {
    mangaId: string
    sourceId: string
    sourceMangaId: string
    sourceManga?: SourceManga
  }
): Promise<{ sourceRowId: string, syncJobId: string }> {
  const existing = await db.select({ id: mangaSources.id })
    .from(mangaSources)
    .where(and(
      eq(mangaSources.mangaId, input.mangaId),
      eq(mangaSources.sourceId, input.sourceId)
    ))
    .get()

  if (existing) {
    throw new Error(`Source already linked: ${input.sourceId}`)
  }

  const sourceManga = input.sourceManga ?? await getSources().listing({
    sourceId: input.sourceId,
    listingId: input.sourceMangaId
  }).manga()
  const { title: originalTitle, lang: originalLang } = pickOriginalTitle(sourceManga.translations.titles)
  const matchKey = normalizeMatchKey(originalTitle)
  const languages = [...(sourceDescriptor(input.sourceId)?.defaultLanguages ?? ['en'])]

  const sourceRowId = crypto.randomUUID()
  const syncJobId = crypto.randomUUID()

  await db.insert(mangaSources).values({
    id: sourceRowId,
    mangaId: input.mangaId,
    sourceId: input.sourceId,
    sourceMangaId: input.sourceMangaId,
    sourceUrl: null,
    originalTitle,
    originalLang,
    matchKey,
    perLocaleTitles: JSON.stringify(sourceManga.translations.titles),
    languages: JSON.stringify(languages),
    syncPriority: null,
    ...sourceSyncPhasePatch({ phase: 'idle' })
  })

  // Backfill empty canonical synopsis / credits from the newly linked source.
  const mangaRow = await db.select({
    description: manga.description,
    author: manga.author,
    artist: manga.artist
  })
    .from(manga)
    .where(and(eq(manga.id, input.mangaId), isNull(manga.deletedAt)))
    .get()

  if (mangaRow) {
    const patch: {
      description?: string
      author?: string
      artist?: string
      updatedAt: Date
    } = { updatedAt: new Date() }

    if (!mangaRow.description?.trim() && sourceManga.description?.trim()) {
      patch.description = sourceManga.description.trim()
    }
    if (!mangaRow.author?.trim() && sourceManga.author?.trim()) {
      patch.author = sourceManga.author.trim()
    }
    if (!mangaRow.artist?.trim() && sourceManga.artist?.trim()) {
      patch.artist = sourceManga.artist.trim()
    }

    if (patch.description || patch.author || patch.artist) {
      await db.update(manga)
        .set(patch)
        .where(eq(manga.id, input.mangaId))
    }
  }

  await dispatchSyncQueueMessage(env, {
    type: 'sync-chapters',
    jobId: syncJobId,
    mangaId: input.mangaId,
    sourceId: input.sourceId,
    sourceMangaId: input.sourceMangaId
  })

  return { sourceRowId, syncJobId }
}
