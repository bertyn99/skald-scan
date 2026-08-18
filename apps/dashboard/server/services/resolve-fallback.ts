import {
  manga,
  mangaSources,
  mangaTranslations
} from '@skald-scan/shared'
import {
  buildLocalInventory,
  type FallbackCandidatePayload
} from '@skald-scan/sources'
import { eq } from 'drizzle-orm'

import { getSources } from '../utils/sources'
import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/storage'
import type { ResolveFallbackQueueMessage } from '../utils/storage'
import type { SyncQueueRuntimeEnv } from '../utils/sync-queue'
import { useDrizzle } from '../utils/drizzle'
import { logger } from '../utils/logger'
import { linkMangaSource } from './link-manga-source'

export async function handleResolveFallback(
  message: ResolveFallbackQueueMessage,
  env: SyncQueueRuntimeEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId))) {
    return
  }

  const db = useDrizzle(env.DB)

  try {
    const mangaRow = await db.select({
      title: manga.title,
      description: manga.description,
      canonicalMatchKey: manga.canonicalMatchKey,
      canonicalOriginalTitle: manga.canonicalOriginalTitle
    })
      .from(manga)
      .where(eq(manga.id, message.mangaId))
      .get()

    if (!mangaRow) {
      throw new Error(`Manga not found: ${message.mangaId}`)
    }

    const translationRows = await db.select({
      title: mangaTranslations.title,
      description: mangaTranslations.description,
      altTitles: mangaTranslations.altTitles
    })
      .from(mangaTranslations)
      .where(eq(mangaTranslations.mangaId, message.mangaId))
      .all()

    const sourceRows = await db.select({
      sourceId: mangaSources.sourceId,
      originalTitle: mangaSources.originalTitle,
      perLocaleTitles: mangaSources.perLocaleTitles
    })
      .from(mangaSources)
      .where(eq(mangaSources.mangaId, message.mangaId))
      .all()

    const existingSourceIds = new Set(sourceRows.map(row => row.sourceId))

    const sourceTitles: string[] = []
    for (const row of sourceRows) {
      if (row.originalTitle?.trim()) sourceTitles.push(row.originalTitle.trim())
      if (row.perLocaleTitles) {
        try {
          const parsed = JSON.parse(row.perLocaleTitles) as Record<string, string>
          for (const value of Object.values(parsed)) {
            if (value?.trim()) sourceTitles.push(value.trim())
          }
        } catch {
          // ignore malformed perLocaleTitles
        }
      }
    }

    const local = buildLocalInventory({
      title: mangaRow.title,
      description: mangaRow.description,
      canonicalOriginalTitle: mangaRow.canonicalOriginalTitle,
      translationTitles: translationRows,
      translationDescriptions: translationRows.map(row => row.description),
      sourceTitles
    })

    const discovered = await getSources().fallback({
      titles: [
        mangaRow.title,
        mangaRow.canonicalOriginalTitle,
        ...sourceTitles,
        ...translationRows.map(row => row.title).filter((title): title is string => Boolean(title))
      ].filter((title): title is string => Boolean(title?.trim())),
      descriptions: [
        mangaRow.description,
        ...translationRows.map(row => row.description)
      ].filter((text): text is string => Boolean(text?.trim())),
      canonicalMatchKey: mangaRow.canonicalMatchKey,
      canonicalOriginalTitle: mangaRow.canonicalOriginalTitle,
      alreadyLinked: existingSourceIds
    })

    const autoLinked: FallbackCandidatePayload[] = []
    for (const candidate of discovered.high) {
      try {
        await linkMangaSource(db, env, {
          mangaId: message.mangaId,
          sourceId: candidate.payload.sourceId,
          sourceMangaId: candidate.payload.sourceMangaId,
          sourceManga: candidate.sourceManga
        })
        autoLinked.push(candidate.payload)
        existingSourceIds.add(candidate.payload.sourceId)

        logger.info('Fallback source auto-linked', {
          mangaId: message.mangaId,
          sourceId: candidate.payload.sourceId,
          sourceMangaId: candidate.payload.sourceMangaId,
          title: candidate.payload.title
        })
      } catch (error) {
        logger.warn('Fallback auto-link failed', {
          mangaId: message.mangaId,
          sourceId: candidate.payload.sourceId,
          sourceMangaId: candidate.payload.sourceMangaId,
          error: String(error)
        })
      }
    }

    if (autoLinked.length === 0 && discovered.mid.length === 0) {
      logger.info('No fallback sources found', {
        mangaId: message.mangaId,
        title: mangaRow.canonicalOriginalTitle ?? mangaRow.title,
        nearMisses: discovered.nearMisses
      })
    }

    await completeQueueJob(env.DB, message.jobId, {
      mangaId: message.mangaId,
      autoLinked,
      candidates: discovered.mid,
      libraryDescription: local.displayDescription
    })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}
