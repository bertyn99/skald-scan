import {
  manga,
  mangaSources,
  normalizeMatchKey,
  pickOriginalTitle,
  SyncStatus
} from '@skald-scan/shared'
import { eq } from 'drizzle-orm'

import { getSource, getSourceOrchestrator } from '../utils/sources'
import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/storage'
import type { ResolveFallbackQueueMessage } from '../utils/storage'
import { dispatchSyncQueueMessage, type SyncQueueRuntimeEnv } from '../utils/sync-queue'
import { useDrizzle } from '../utils/drizzle'

const MAX_DISCOVERIES_PER_INVOCATION = 3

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
      canonicalMatchKey: manga.canonicalMatchKey,
      canonicalOriginalTitle: manga.canonicalOriginalTitle
    })
      .from(manga)
      .where(eq(manga.id, message.mangaId))
      .get()

    if (!mangaRow) {
      throw new Error(`Manga not found: ${message.mangaId}`)
    }

    const existingSources = await db.select({ sourceId: mangaSources.sourceId })
      .from(mangaSources)
      .where(eq(mangaSources.mangaId, message.mangaId))
      .all()
    const existingSourceIds = new Set(existingSources.map(s => s.sourceId))

    const orchestrator = getSourceOrchestrator()
    const searchTitle = mangaRow.canonicalOriginalTitle ?? mangaRow.title
    const searchResults = await orchestrator.searchManga(
      searchTitle,
      { limit: 5 },
      { aggregate: true }
    )

    const canonicalMatchKey = mangaRow.canonicalMatchKey
    let discoveries = 0

    for (const result of searchResults) {
      if (discoveries >= MAX_DISCOVERIES_PER_INVOCATION) {
        break
      }

      const matchSourceId = result.sourceId

      // Skip sources we already have linked to this manga.
      if (existingSourceIds.has(matchSourceId)) {
        continue
      }

      for (const match of result.data) {
        if (discoveries >= MAX_DISCOVERIES_PER_INVOCATION) {
          break
        }

        const matchMangaId = match.id

        try {
          // Fetch full manga details from the candidate source.
          const source = getSource(matchSourceId)
          const sourceManga = await source.getManga(matchMangaId)

          // Compute matchKey from the original-language title — same method as import.
          const { title: originalTitle, lang: originalLang } = pickOriginalTitle(sourceManga.translations.titles)
          const sourceMatchKey = normalizeMatchKey(originalTitle)

          // Cross-source identity check: both keys must be derived from
          // original-language titles (not English/localized titles).
          if (!sourceMatchKey || !canonicalMatchKey || sourceMatchKey !== canonicalMatchKey) {
            continue
          }

          await db.insert(mangaSources).values({
            id: crypto.randomUUID(),
            mangaId: message.mangaId,
            sourceId: matchSourceId,
            sourceMangaId: matchMangaId,
            sourceUrl: null,
            originalTitle,
            originalLang,
            matchKey: sourceMatchKey,
            perLocaleTitles: JSON.stringify(sourceManga.translations.titles),
            syncPriority: null,
            syncStatus: SyncStatus.Idle
          })

          await dispatchSyncQueueMessage(env, {
            type: 'sync-chapters',
            jobId: crypto.randomUUID(),
            mangaId: message.mangaId,
            sourceId: matchSourceId,
            sourceMangaId: matchMangaId
          })

          discoveries++

          console.log(JSON.stringify({
            level: 'info',
            message: 'Fallback source discovered',
            mangaId: message.mangaId,
            sourceId: matchSourceId,
            sourceMangaId: matchMangaId,
            title: match.title
          }))
        } catch (error) {
          console.warn(JSON.stringify({
            level: 'warn',
            message: 'Fallback source discovery failed',
            mangaId: message.mangaId,
            sourceId: matchSourceId,
            sourceMangaId: matchMangaId,
            error: String(error)
          }))
        }
      }
    }

    if (discoveries === 0) {
      console.log(JSON.stringify({
        level: 'info',
        message: 'No fallback sources found',
        mangaId: message.mangaId,
        title: searchTitle
      }))
    }

    await completeQueueJob(env.DB, message.jobId, { sourcesDiscovered: discoveries })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}
