import type { OriginFormat } from '@skald-scan/shared'
import { ChapterStatus, Language, isChapterAwaitingPages, parseLanguageList, suggestedReadingModeFromFormat } from '@skald-scan/shared'
import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { getMangaDetailRow } from '../../queries/catalog'
import { listChapterSummariesForManga } from '../../queries/chapters'
import { listCategoriesForManga } from '../../queries/taxonomy'
import {
  getMangaTranslation,
  listMangaTranslationLanguages
} from '../../queries/manga'
import { getPrimarySourceRow, listMangaSourceSummaries } from '../../queries/sources'
import { assertMangaReadable, chapterVisibilityFilters } from '../../utils/catalog-visibility'
import { isCatalogAdmin, useDrizzle, readEventParam } from '../../utils/storage'
import { resolveResponseLanguage } from '../../utils/language'
import { backfillMangaDescription, resolveMangaDescription } from '../../utils/resolve-manga-description'

function safeJsonParse(raw: string | null | undefined): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export default defineEventHandler(async (event) => {
  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)
  const isAdmin = isCatalogAdmin(event)
  await assertMangaReadable(event, mangaId, db)

  const { language: requestedLang } = resolveResponseLanguage(event)

  const [item, chapterItems, syncRow, requestedTranslation, availableLangs, sourceRows, categoryRows] = await Promise.all([
    getMangaDetailRow(db, mangaId, { audience: isAdmin ? 'admin' : 'reader' }),
    listChapterSummariesForManga(db, mangaId, chapterVisibilityFilters(isAdmin)),
    getPrimarySourceRow(db, mangaId),
    getMangaTranslation(db, mangaId, requestedLang),
    listMangaTranslationLanguages(db, mangaId),
    isAdmin ? listMangaSourceSummaries(db, mangaId) : Promise.resolve([]),
    listCategoriesForManga(db, mangaId)
  ])

  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const imported = chapterItems.filter(c => c.status === ChapterStatus.Available).length
  const importing = chapterItems.filter(c => isChapterAwaitingPages(c.status)).length
  const total = syncRow?.remoteChapterCount ?? chapterItems.length

  const resolvedTitle = requestedTranslation?.title ?? item.title
  const resolvedTags = requestedTranslation?.tags ?? item.tags
  const languageFallback = !requestedTranslation && requestedLang !== Language.En

  const metadata = await resolveMangaDescription(db, mangaId, requestedLang, {
    description: requestedTranslation?.description ?? item.description,
    author: item.author,
    artist: item.artist
  })

  if (metadata.source === 'remote' && metadata.description) {
    void backfillMangaDescription(db, mangaId, metadata)
  }

  const resolvedDescription = metadata.description
  const resolvedAuthor = metadata.author
  const resolvedArtist = metadata.artist

  const createdAtMs = item.createdAt instanceof Date ? item.createdAt.getTime() : Number(item.createdAt ?? 0)
  const updatedAtMs = item.updatedAt instanceof Date ? item.updatedAt.getTime() : Number(item.updatedAt ?? 0)

  setResponseHeader(event, 'Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600')
  setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')
  setResponseHeader(event, 'ETag', `"${mangaId}:${requestedLang}:${updatedAtMs}:${item.likeCount ?? 0}"`)
  if (languageFallback) {
    setResponseHeader(event, 'X-Language-Fallback', Language.En)
  }

  const suggestedReadingMode = suggestedReadingModeFromFormat(
    item.originFormat as OriginFormat | null,
    item.isWebtoon ?? false,
    item.canonicalOriginalLang
  )

  return {
    manga: {
      id: item.id,
      title: resolvedTitle,
      author: resolvedAuthor,
      artist: resolvedArtist,
      description: resolvedDescription,
      coverUrl: item.coverUrl,
      status: item.status,
      tags: resolvedTags,
      mangaDexId: item.mangaDexId,
      chapterCount: chapterItems.length,
      likeCount: item.likeCount ?? 0,
      originFormat: item.originFormat,
      isWebtoon: item.isWebtoon ?? false,
      suggestedReadingMode,
      categories: categoryRows.map(row => ({
        facet: row.facet,
        category: row.category
      })),
      createdAt: createdAtMs,
      updatedAt: updatedAtMs,
      resolvedLanguage: requestedLang,
      languageFallback,
      availableLanguages: availableLangs
    },
    chapters: chapterItems,
    sync: isAdmin && syncRow
      ? {
          status: syncRow.syncStatus,
          lastSyncedAt: syncRow.lastSyncedAt ?? null,
          lastError: syncRow.lastError ?? null,
          languages: parseLanguageList(safeJsonParse(syncRow.languages))
        }
      : null,
    chapterStats: {
      importing,
      imported,
      total
    },
    sources: isAdmin
      ? sourceRows.map(row => ({
          id: row.id,
          sourceId: row.sourceId,
          sourceMangaId: row.sourceMangaId,
          syncPriority: row.syncPriority,
          syncStatus: row.syncStatus,
          lastSyncedAt: row.lastSyncedAt instanceof Date ? row.lastSyncedAt.getTime() : (row.lastSyncedAt ? Number(row.lastSyncedAt) : null),
          lastError: row.lastError ?? null
        }))
      : []
  }
})
