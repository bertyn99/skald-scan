import {
  manga,
  mangaSources,
  MangaStatus,
  normalizeMatchKey,
  parseLanguageList,
  SourceId
} from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'

import { invalidateCatalogListCache } from '../utils/nitro-cache'
import { formatJobError } from '../utils/format-job-error'
import { resolveFirstImportLanguages } from '../utils/import-languages'
import { markSourceError, sourceSyncPhasePatch } from '../utils/source-sync-phase'
import {
  findMangaIdByCanonicalMatchKey,
  findMangaIdByMangaDexId
} from '../queries/manga'
import {
  findSourceRowByProviderId,
  findSourceRowOnManga
} from '../queries/sources'
import {
  ensureMangaReadyForImport,
  type DrizzleDb
} from './resolve-manga-import'

export type PrepareMangaImportInput = {
  sourceId: string
  sourceMangaId: string
  title?: string | null
  coverUrl?: string | null
  status?: string | null
  languages?: string[]
}

export type PrepareMangaImportResult = {
  mangaId: string
  created: boolean
}

export async function prepareMangaImport(
  db: DrizzleDb,
  input: PrepareMangaImportInput
): Promise<PrepareMangaImportResult> {
  const languages = input.languages && input.languages.length > 0
    ? parseLanguageList(input.languages)
    : resolveFirstImportLanguages(input.sourceId)
  const languagesJson = JSON.stringify(languages)
  const title = input.title?.trim() || 'Importing…'
  const searchMatchKey = normalizeMatchKey(title)
  const coverUrl = input.coverUrl ?? null
  const status = input.status && Object.values(MangaStatus).includes(input.status as MangaStatus)
    ? input.status as MangaStatus
    : MangaStatus.Ongoing

  const stub = {
    title,
    coverUrl,
    status,
    sourceId: input.sourceId,
    sourceMangaId: input.sourceMangaId
  }

  const existingSource = await findSourceRowByProviderId(
    db,
    input.sourceId,
    input.sourceMangaId
  )

  if (existingSource) {
    await ensureMangaReadyForImport(db, existingSource.mangaId, stub)

    await db.update(mangaSources)
      .set({
        ...sourceSyncPhasePatch({ phase: 'syncing' }),
        languages: languagesJson
      })
      .where(and(
        eq(mangaSources.mangaId, existingSource.mangaId),
        eq(mangaSources.sourceId, input.sourceId)
      ))

    await invalidateCatalogListCache()
    return { mangaId: existingSource.mangaId, created: false }
  }

  let mangaId: string | null = null

  if (input.sourceId === SourceId.MangaDex) {
    mangaId = await findMangaIdByMangaDexId(db, input.sourceMangaId)
  }

  if (!mangaId) {
    mangaId = await findMangaIdByCanonicalMatchKey(db, searchMatchKey)
  }

  if (mangaId) {
    const existingMangaSource = await findSourceRowOnManga(db, mangaId, input.sourceId)

    if (existingMangaSource) {
      await ensureMangaReadyForImport(db, mangaId, stub)

      await db.update(mangaSources)
        .set({
          sourceMangaId: input.sourceMangaId,
          ...sourceSyncPhasePatch({ phase: 'syncing' }),
          languages: languagesJson
        })
        .where(eq(mangaSources.id, existingMangaSource.id))

      await invalidateCatalogListCache()
      return { mangaId, created: false }
    }
  }

  const isNewManga = !mangaId
  mangaId = mangaId ?? crypto.randomUUID()

  if (isNewManga) {
    await db.insert(manga).values({
      id: mangaId,
      title,
      coverUrl,
      status,
      mangaDexId: input.sourceId === SourceId.MangaDex ? input.sourceMangaId : null,
      canonicalOriginalTitle: title,
      canonicalOriginalLang: null,
      canonicalMatchKey: null
    })
  } else {
    await ensureMangaReadyForImport(db, mangaId, stub)

    await db.update(manga)
      .set({
        title,
        ...(coverUrl ? { coverUrl } : {}),
        status,
        ...(input.sourceId === SourceId.MangaDex ? { mangaDexId: input.sourceMangaId } : {})
      })
      .where(eq(manga.id, mangaId))
  }

  await db.insert(mangaSources).values({
    id: crypto.randomUUID(),
    mangaId,
    sourceId: input.sourceId,
    sourceMangaId: input.sourceMangaId,
    sourceUrl: null,
    originalTitle: title,
    originalLang: null,
    matchKey: searchMatchKey,
    perLocaleTitles: JSON.stringify({}),
    syncPriority: isNewManga ? 0 : null,
    autoSyncEnabled: true,
    ...sourceSyncPhasePatch({ phase: 'syncing' }),
    languages: languagesJson
  })

  await invalidateCatalogListCache()
  return { mangaId, created: isNewManga }
}

export async function markMangaSourceImportError(
  db: DrizzleDb,
  mangaId: string,
  sourceId: string,
  error: unknown
): Promise<void> {
  await markSourceError(db, { mangaId, sourceId }, formatJobError(error))
}
