import {
  manga,
  mangaSources,
  normalizeMatchKey,
  parseLanguageList,
  pickOriginalTitle,
  SourceId
} from '@skald-scan/shared'
import { and, eq, isNotNull } from 'drizzle-orm'

import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/storage'
import type { ImportMangaQueueMessage } from '../utils/storage'
import { canonicalCoverApiPath, mirrorCoverToR2 } from '../utils/cover'
import { isExternalCoverUrl } from '../utils/media-ssrf'
import { logger } from '../utils/logger'
import { dispatchSyncQueueMessage, type SyncQueueRuntimeEnv } from '../utils/sync-queue'
import { useDrizzle } from '../utils/drizzle'
import { refreshTranslationsFromSource } from '../utils/translations'
import { getSources } from '../utils/sources'
import { resolveFirstImportLanguages } from '../utils/import-languages'
import { markMangaSourceImportError } from './prepare-manga-import'
import { invalidateCatalogListCache, invalidateEngagementCaches } from '../utils/nitro-cache'
import { applyTaxonomyFromImport } from './popularity/taxonomy-write'
import {
  findMangaIdByCanonicalMatchKey
} from '../queries/manga'
import { findSourceRowOnManga } from '../queries/sources'
import {
  ensureMangaReadyForImport,
  mergeImportStubIntoOwner,
  resolveImportMangaId
} from './resolve-manga-import'
import { sourceSyncPhasePatch } from '../utils/source-sync-phase'

export async function handleImportManga(
  message: ImportMangaQueueMessage,
  env: SyncQueueRuntimeEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, { type: 'import-manga' }))) {
    return
  }

  const db = useDrizzle(env.DB)
  const languages = parseLanguageList(
    message.languages && message.languages.length > 0
      ? message.languages
      : resolveFirstImportLanguages(message.sourceId)
  )
  let mangaId: string | null = message.libraryMangaId ?? null
  let didMerge = false

  try {
    const sourceManga = await getSources().listing({
      sourceId: message.sourceId,
      listingId: message.sourceMangaId
    }).manga()

    const title = sourceManga.title
    const description = sourceManga.description
    const coverUrl = sourceManga.coverUrl
    const status = sourceManga.status
    const author = sourceManga.author
    const artist = sourceManga.artist
    const tagsJson = sourceManga.tags.length > 0 ? JSON.stringify(sourceManga.tags) : null

    const { title: originalTitle, lang: originalLang } = pickOriginalTitle(sourceManga.translations.titles)
    const matchKey = normalizeMatchKey(originalTitle)

    const resolvedMangaId = await resolveImportMangaId(db, {
      sourceId: message.sourceId,
      sourceMangaId: message.sourceMangaId,
      canonicalMatchKey: message.libraryMangaId ? null : matchKey,
      libraryMangaId: message.libraryMangaId
    })

    const isPreparedImport = Boolean(message.libraryMangaId)
    const isNewManga = !resolvedMangaId
    mangaId = resolvedMangaId ?? mangaId ?? crypto.randomUUID()

    if (isPreparedImport && matchKey) {
      const ownerMangaId = await findMangaIdByCanonicalMatchKey(db, matchKey)
      if (ownerMangaId && ownerMangaId !== mangaId) {
        didMerge = await mergeImportStubIntoOwner(
          db,
          mangaId,
          ownerMangaId,
          message.sourceId
        )
        if (didMerge) {
          mangaId = ownerMangaId
        }
      }
    }

    if (isPreparedImport || !isNewManga) {
      await ensureMangaReadyForImport(db, mangaId, {
        title,
        coverUrl,
        status,
        sourceId: message.sourceId,
        sourceMangaId: message.sourceMangaId
      })
    }

    const mangaValues = {
      title,
      description,
      coverUrl,
      status,
      author,
      artist,
      tags: tagsJson,
      mangaDexId: message.sourceId === SourceId.MangaDex ? message.sourceMangaId : null,
      canonicalOriginalTitle: originalTitle,
      canonicalOriginalLang: originalLang,
      canonicalMatchKey: matchKey
    }

    if (isNewManga) {
      if (matchKey) {
        const [inserted] = await db.insert(manga)
          .values({ id: mangaId, ...mangaValues })
          .onConflictDoUpdate({
            target: manga.canonicalMatchKey,
            targetWhere: isNotNull(manga.canonicalMatchKey),
            set: { updatedAt: new Date() }
          })
          .returning({ id: manga.id })
        if (inserted) {
          mangaId = inserted.id
        }
      } else {
        await db.insert(manga).values({ id: mangaId, ...mangaValues })
      }
    } else if (!didMerge) {
      const finalSourceRow = await findSourceRowOnManga(db, mangaId, message.sourceId)
      const isPrimarySource = Boolean(finalSourceRow) || isPreparedImport

      await db.update(manga)
        .set({
          title,
          description,
          coverUrl,
          status,
          author,
          artist,
          tags: tagsJson,
          ...(message.sourceId === SourceId.MangaDex ? { mangaDexId: message.sourceMangaId } : {}),
          ...(isPrimarySource
            ? {
                canonicalOriginalTitle: originalTitle,
                canonicalOriginalLang: originalLang,
                canonicalMatchKey: matchKey
              }
            : {})
        })
        .where(eq(manga.id, mangaId))
    }

    if (coverUrl && isExternalCoverUrl(coverUrl) && !didMerge) {
      try {
        if (await mirrorCoverToR2(env.STORAGE, mangaId, coverUrl)) {
          await db.update(manga)
            .set({ coverUrl: canonicalCoverApiPath(mangaId) })
            .where(eq(manga.id, mangaId))
        }
      } catch (error) {
        logger.warn('Cover mirror failed during import', {
          mangaId,
          sourceId: message.sourceId,
          error: String(error)
        })
      }
    }

    const languagesJson = JSON.stringify(languages)
    const finalSourceRow = await findSourceRowOnManga(db, mangaId, message.sourceId)

    if (!finalSourceRow) {
      await db.insert(mangaSources).values({
        id: crypto.randomUUID(),
        mangaId,
        sourceId: message.sourceId,
        sourceMangaId: message.sourceMangaId,
        sourceUrl: null,
        originalTitle,
        originalLang,
        matchKey,
        perLocaleTitles: JSON.stringify(sourceManga.translations.titles),
        syncPriority: isNewManga && !didMerge ? 0 : null,
        autoSyncEnabled: true,
        ...sourceSyncPhasePatch({ phase: 'syncing' }),
        languages: languagesJson
      })
    } else {
      await db.update(mangaSources)
        .set({
          sourceMangaId: message.sourceMangaId,
          sourceUrl: null,
          originalTitle,
          originalLang,
          matchKey,
          perLocaleTitles: JSON.stringify(sourceManga.translations.titles),
          ...sourceSyncPhasePatch({ phase: 'syncing' }),
          languages: languagesJson
        })
        .where(and(
          eq(mangaSources.mangaId, mangaId),
          eq(mangaSources.sourceId, message.sourceId)
        ))
    }

    await refreshTranslationsFromSource(db, mangaId, sourceManga.translations, languages)

    await applyTaxonomyFromImport(db, mangaId, {
      tags: sourceManga.tags,
      originFormat: sourceManga.originFormat ?? undefined,
      isWebtoon: sourceManga.isWebtoon ?? undefined,
      contentRating: sourceManga.contentRating ?? undefined,
      popularity: sourceManga.popularity,
      canonicalOriginalLang: originalLang,
      sourceId: message.sourceId
    })

    try {
      await dispatchSyncQueueMessage(env, {
        type: 'sync-chapters',
        jobId: crypto.randomUUID(),
        mangaId,
        sourceId: message.sourceId,
        sourceMangaId: message.sourceMangaId
      })
    } catch (error) {
      logger.error('Chapter sync dispatch failed after manga import', {
        mangaId,
        sourceId: message.sourceId,
        sourceMangaId: message.sourceMangaId,
        error: String(error)
      })

      await markMangaSourceImportError(db, mangaId, message.sourceId, error)
    }

    await completeQueueJob(env.DB, message.jobId, { mangaId })
    await invalidateCatalogListCache()
    await invalidateEngagementCaches()
  } catch (error) {
    const failedMangaId = mangaId ?? message.libraryMangaId
    if (failedMangaId) {
      await markMangaSourceImportError(db, failedMangaId, message.sourceId, error)
    }
    await failQueueJob(env.DB, message.jobId, error, failedMangaId ? { mangaId: failedMangaId } : undefined)
    throw error
  }
}
