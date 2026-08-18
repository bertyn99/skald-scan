import { manga, mangaSources, SourceId } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'

import {
  findMangaIdByCanonicalMatchKey,
  findMangaIdByMangaDexId,
  getMangaRow
} from '../queries/manga'
import {
  findSourceRowByProviderId,
  findSourceRowOnManga
} from '../queries/sources'
import { migrateEngagementOnMerge } from './popularity/taxonomy-write'
import type { useDrizzle } from '../utils/drizzle'

export type DrizzleDb = ReturnType<typeof useDrizzle>

export type MangaImportStub = {
  title: string
  coverUrl: string | null
  status: string
  sourceId: string
  sourceMangaId: string
}

/**
 * Re-import must make the library row visible again. Soft-deleted manga still has
 * manga_sources rows, so prepare would otherwise return a hidden mangaId.
 */
export async function ensureMangaReadyForImport(
  db: DrizzleDb,
  mangaId: string,
  stub: MangaImportStub
): Promise<void> {
  const row = await getMangaRow(db, mangaId)

  if (!row) {
    await db.insert(manga).values({
      id: mangaId,
      title: stub.title,
      coverUrl: stub.coverUrl,
      status: stub.status,
      mangaDexId: stub.sourceId === SourceId.MangaDex ? stub.sourceMangaId : null,
      canonicalOriginalTitle: stub.title,
      canonicalOriginalLang: null,
      canonicalMatchKey: null
    })
    return
  }

  if (!row.deletedAt) {
    return
  }

  await db.update(manga)
    .set({
      deletedAt: null,
      title: stub.title,
      ...(stub.coverUrl ? { coverUrl: stub.coverUrl } : {}),
      status: stub.status,
      updatedAt: new Date()
    })
    .where(eq(manga.id, mangaId))
}

/**
 * Merges a prepared-import stub manga into an existing owner manga.
 * Moves the stub's source row (with syncPriority reset to null) or deletes the
 * duplicate if the owner already has that source. Hard-deletes the stub.
 */
export async function mergeImportStubIntoOwner(
  db: DrizzleDb,
  stubMangaId: string,
  ownerMangaId: string,
  sourceId: string
): Promise<boolean> {
  if (stubMangaId === ownerMangaId) {
    return false
  }

  const stubSourceRow = await findSourceRowOnManga(db, stubMangaId, sourceId)
  const ownerSourceRow = await findSourceRowOnManga(db, ownerMangaId, sourceId)

  if (stubSourceRow) {
    if (ownerSourceRow) {
      await db.delete(mangaSources)
        .where(eq(mangaSources.id, stubSourceRow.id))
    } else {
      await db.update(mangaSources)
        .set({
          mangaId: ownerMangaId,
          syncPriority: null
        })
        .where(eq(mangaSources.id, stubSourceRow.id))
    }
  }

  await migrateEngagementOnMerge(db, stubMangaId, ownerMangaId)

  await db.delete(manga)
    .where(eq(manga.id, stubMangaId))

  return true
}

export type ResolveImportMangaIdInput = {
  sourceId: string
  sourceMangaId: string
  canonicalMatchKey?: string | null
  libraryMangaId?: string | null
}

export async function resolveImportMangaId(
  db: DrizzleDb,
  input: ResolveImportMangaIdInput
): Promise<string | null> {
  if (input.libraryMangaId) {
    return input.libraryMangaId
  }

  const existingSource = await findSourceRowByProviderId(
    db,
    input.sourceId,
    input.sourceMangaId
  )
  if (existingSource) {
    return existingSource.mangaId
  }

  if (input.sourceId === SourceId.MangaDex) {
    const mangaDexMatch = await findMangaIdByMangaDexId(db, input.sourceMangaId)
    if (mangaDexMatch) {
      return mangaDexMatch
    }
  }

  return findMangaIdByCanonicalMatchKey(db, input.canonicalMatchKey ?? null)
}
