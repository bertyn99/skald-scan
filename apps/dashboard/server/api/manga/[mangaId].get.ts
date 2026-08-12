import { chapters, ChapterStatus, Language, manga, mangaCategories, mangaSources, mangaTranslations, OriginFormat, parseLanguageList, suggestedReadingModeFromFormat } from '@skald-scan/shared'
import { and, asc, eq } from 'drizzle-orm'
import { createError, defineEventHandler, setResponseHeader } from 'h3'

import { assertMangaReadable, catalogVisibilityFilters } from '../../utils/catalog-visibility'
import { getPrimarySourceRow, isCatalogAdmin, useDrizzle, readEventParam } from '../../utils/storage'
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

  // Parallel queries: canonical manga row + chapters list + sync row +
  // translation for the requested language + distinct available languages +
  // all source rows.
  const [item, chapterItems, syncRow, requestedTranslation, availableLangs, sourceRows, categoryRows] = await Promise.all([
    db.select({
      id: manga.id,
      title: manga.title,
      description: manga.description,
      coverUrl: manga.coverUrl,
      status: manga.status,
      mangaDexId: manga.mangaDexId,
      author: manga.author,
      artist: manga.artist,
      tags: manga.tags,
      likeCount: manga.likeCount,
      originFormat: manga.originFormat,
      isWebtoon: manga.isWebtoon,
      canonicalOriginalLang: manga.canonicalOriginalLang,
      createdAt: manga.createdAt,
      updatedAt: manga.updatedAt
    })
      .from(manga)
      .where(and(eq(manga.id, mangaId), ...catalogVisibilityFilters(isAdmin)))
      .get(),

    db.select({
      id: chapters.id,
      title: chapters.title,
      chapterNumber: chapters.chapterNumber,
      language: chapters.language,
      pagesCount: chapters.pagesCount,
      status: chapters.status
    })
      .from(chapters)
      .where(eq(chapters.mangaId, mangaId))
      .orderBy(asc(chapters.chapterNumber))
      .all(),

    getPrimarySourceRow(db, mangaId),

    db.select({
      title: mangaTranslations.title,
      description: mangaTranslations.description,
      tags: mangaTranslations.tags
    })
      .from(mangaTranslations)
      .where(and(
        eq(mangaTranslations.mangaId, mangaId),
        eq(mangaTranslations.language, requestedLang)
      ))
      .get(),

    db.select({ language: mangaTranslations.language })
      .from(mangaTranslations)
      .where(eq(mangaTranslations.mangaId, mangaId))
      .all(),

    isAdmin
      ? db.select({
          id: mangaSources.id,
          sourceId: mangaSources.sourceId,
          sourceMangaId: mangaSources.sourceMangaId,
          syncPriority: mangaSources.syncPriority,
          syncStatus: mangaSources.syncStatus,
          lastSyncedAt: mangaSources.lastSyncedAt,
          lastError: mangaSources.lastError
        })
          .from(mangaSources)
          .where(eq(mangaSources.mangaId, mangaId))
          .all()
      : Promise.resolve([] as Array<{
          id: string
          sourceId: string
          sourceMangaId: string
          syncPriority: number | null
          syncStatus: string
          lastSyncedAt: Date | number | null
          lastError: string | null
        }>),

    db.select({
      facet: mangaCategories.facet,
      category: mangaCategories.category
    })
      .from(mangaCategories)
      .where(eq(mangaCategories.mangaId, mangaId))
      .all()
  ])

  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const imported = chapterItems.filter(c => c.status === ChapterStatus.Available).length
  const importing = chapterItems.filter(c => c.status === ChapterStatus.Processing).length
  const total = syncRow?.remoteChapterCount ?? chapterItems.length

  // Translation wins over canonical when present for the requested language.
  const resolvedTitle = requestedTranslation?.title ?? item.title
  const resolvedTags = requestedTranslation?.tags ?? item.tags
  const languageFallback = !requestedTranslation && requestedLang !== Language.En

  const metadata = await resolveMangaDescription(db, mangaId, requestedLang, {
    description: requestedTranslation?.description ?? item.description,
    author: item.author,
    artist: item.artist
  })

  if (metadata.source === 'remote' && metadata.description) {
  // Persist in background so search/FTS catches up when the local DB is healthy.
    void backfillMangaDescription(db, mangaId, metadata)
  }

  const resolvedDescription = metadata.description
  const resolvedAuthor = metadata.author
  const resolvedArtist = metadata.artist

  // Drizzle timestamp_ms returns Date; the API contract (MangaFull) is epoch ms.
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
      availableLanguages: availableLangs.map(r => r.language).filter((l): l is string => Boolean(l))
    },
    chapters: chapterItems,
    // Sync / source linkage is admin-only — guests must not learn upstream IDs or pipeline errors.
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
