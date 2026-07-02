import {
  DEFAULT_LANGUAGES,
  manga,
  mangaSources,
  normalizeMatchKey,
  parseLanguageList,
  pickOriginalTitle,
  SourceId,
  SyncStatus
} from '@skald-scan/shared'
import { and, eq, isNotNull } from 'drizzle-orm'

import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/storage'
import type { ImportMangaQueueMessage } from '../utils/storage'
import { canonicalCoverApiPath, isExternalCoverUrl, mirrorCoverToR2 } from '../utils/cover'
import { dispatchSyncQueueMessage, type SyncQueueRuntimeEnv } from '../utils/sync-queue'
import { useDrizzle } from '../utils/drizzle'
import { refreshTranslationsFromSource } from '../utils/translations'
import { getSource } from '../utils/sources'

export async function handleImportManga(
  message: ImportMangaQueueMessage,
  env: SyncQueueRuntimeEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId))) {
    return
  }

  const db = useDrizzle(env.DB)
  const languages = parseLanguageList(message.languages ?? DEFAULT_LANGUAGES)

  try {
    const source = getSource(message.sourceId)
    const sourceManga = await source.getManga(message.sourceMangaId)

    const title = sourceManga.title
    const description = sourceManga.description
    const coverUrl = sourceManga.coverUrl
    const status = sourceManga.status
    const author = sourceManga.author
    const artist = sourceManga.artist
    const tagsJson = sourceManga.tags.length > 0 ? JSON.stringify(sourceManga.tags) : null

    const { title: originalTitle, lang: originalLang } = pickOriginalTitle(sourceManga.translations.titles)
    const matchKey = normalizeMatchKey(originalTitle)

    const existingSource = await db.select({ mangaId: mangaSources.mangaId })
      .from(mangaSources)
      .where(and(
        eq(mangaSources.sourceId, message.sourceId),
        eq(mangaSources.sourceMangaId, message.sourceMangaId)
      ))
      .get()

    let mangaId = existingSource?.mangaId ?? null

    if (!mangaId && message.sourceId === SourceId.MangaDex) {
      const existingManga = await db.select({ id: manga.id })
        .from(manga)
        .where(eq(manga.mangaDexId, message.sourceMangaId))
        .get()
      mangaId = existingManga?.id ?? null
    }

    // Cross-source dedup: if no source-specific match, try canonicalMatchKey
    if (!mangaId && matchKey) {
      const matchKeyMatch = await db.select({ id: manga.id })
        .from(manga)
        .where(eq(manga.canonicalMatchKey, matchKey))
        .get()
      if (matchKeyMatch) {
        mangaId = matchKeyMatch.id
      }
    }

    const isNewManga = !mangaId
    mangaId = mangaId ?? crypto.randomUUID()

    if (isNewManga) {
      if (matchKey) {
        const [inserted] = await db.insert(manga)
          .values({
            id: mangaId,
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
          })
          .onConflictDoUpdate({
            target: manga.canonicalMatchKey,
            // Partial unique index manga_match_key_uniq (WHERE canonical_match_key IS NOT NULL).
            targetWhere: isNotNull(manga.canonicalMatchKey),
            set: { updatedAt: new Date() }
          })
          .returning({ id: manga.id })
        if (inserted) {
          mangaId = inserted.id
        }
      } else {
        await db.insert(manga).values({
          id: mangaId,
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
        })
      }
    } else {
      const isPrimarySource = existingSource !== undefined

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

    if (coverUrl && isExternalCoverUrl(coverUrl)) {
      try {
        if (await mirrorCoverToR2(env.STORAGE, mangaId, coverUrl)) {
          await db.update(manga)
            .set({ coverUrl: canonicalCoverApiPath(mangaId) })
            .where(eq(manga.id, mangaId))
        }
      } catch (error) {
        console.warn(JSON.stringify({
          level: 'warn',
          message: 'Cover mirror failed during import',
          mangaId,
          sourceId: message.sourceId,
          error: String(error)
        }))
      }
    }

    const languagesJson = JSON.stringify(languages)

    if (!existingSource) {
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
        syncPriority: isNewManga ? 0 : null,
        autoSyncEnabled: true,
        syncStatus: SyncStatus.Syncing,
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
          syncStatus: SyncStatus.Syncing,
          lastError: null,
          languages: languagesJson
        })
        .where(and(
          eq(mangaSources.mangaId, mangaId),
          eq(mangaSources.sourceId, message.sourceId)
        ))
    }

    await refreshTranslationsFromSource(db, mangaId, sourceManga.translations, languages)

    try {
      await dispatchSyncQueueMessage(env, {
        type: 'sync-chapters',
        jobId: crypto.randomUUID(),
        mangaId,
        sourceId: message.sourceId,
        sourceMangaId: message.sourceMangaId
      })
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        message: 'Chapter sync dispatch failed after manga import',
        mangaId,
        sourceId: message.sourceId,
        sourceMangaId: message.sourceMangaId,
        error: String(error)
      }))

      await db.update(mangaSources)
        .set({
          syncStatus: SyncStatus.Error,
          lastError: String(error)
        })
        .where(and(
          eq(mangaSources.mangaId, mangaId),
          eq(mangaSources.sourceId, message.sourceId)
        ))
    }

    await completeQueueJob(env.DB, message.jobId, { mangaId })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}
