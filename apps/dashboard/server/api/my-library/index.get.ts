import {
  chapters,
  collectionManga,
  manga,
  mangaTranslations
} from '@skald-scan/shared'
import { and, asc, count, desc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { createError, defineEventHandler, setResponseHeader } from 'h3'

import {
  parseCatalogListSort,
  type CatalogListSort
} from '../../utils/catalog-list'
import { ensureUserFavoritesCollection } from '../../utils/favorites-collection'
import { resolveResponseLanguage } from '../../utils/language'
import { useDrizzle, readEventQuery, requireAuthenticatedSession } from '../../utils/storage'

const CACHE_CONTROL = 'private, no-store'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const query = readEventQuery(event)
  const sort = parseCatalogListSort(query.sort)

  const db = useDrizzle(event)
  const collectionId = await ensureUserFavoritesCollection(db, userId)
  const { language: resolvedLang } = resolveResponseLanguage(event)

  const resolvedTitle = sql<string>`coalesce(${mangaTranslations.title}, ${manga.title})`.as('resolved_title')
  const translationsJoin = and(
    eq(mangaTranslations.mangaId, manga.id),
    eq(mangaTranslations.language, resolvedLang)
  )

  const orderBy = myLibraryOrderBy(sort, resolvedTitle)

  const rows = await db.select({
    id: manga.id,
    title: resolvedTitle,
    coverUrl: manga.coverUrl,
    status: manga.status,
    updatedAt: manga.updatedAt,
    chapterCount: count(chapters.id),
    total: sql<number>`count(*) OVER ()`.as('total')
  })
    .from(collectionManga)
    .innerJoin(manga, eq(collectionManga.mangaId, manga.id))
    .leftJoin(mangaTranslations, translationsJoin)
    .leftJoin(chapters, eq(chapters.mangaId, manga.id))
    .where(and(
      eq(collectionManga.collectionId, collectionId),
      isNull(manga.deletedAt)
    ))
    .groupBy(manga.id)
    .orderBy(...orderBy)
    .all()

  setResponseHeader(event, 'Cache-Control', CACHE_CONTROL)
  setResponseHeader(event, 'Vary', 'Accept-Language, Accept-Encoding')

  const total = rows.length > 0 ? Number(rows[0]?.total ?? 0) : 0

  return {
    manga: rows.map(({ total: _t, updatedAt, ...row }) => ({
      id: row.id,
      title: row.title,
      coverUrl: row.coverUrl ?? null,
      status: row.status,
      chapterCount: Number(row.chapterCount) || 0,
      updatedAt: updatedAt instanceof Date ? updatedAt.getTime() : Number(updatedAt ?? 0),
      resolvedLanguage: resolvedLang
    })),
    total,
    resolvedLanguage: resolvedLang
  }
})

function myLibraryOrderBy(
  sort: CatalogListSort,
  resolvedTitle: Parameters<typeof asc>[0]
): SQL[] {
  switch (sort) {
    case 'title_asc':
      return [asc(resolvedTitle), asc(manga.title), asc(manga.id)]
    case 'title_desc':
      return [desc(resolvedTitle), desc(manga.title), desc(manga.id)]
    case 'updated':
      return [desc(sql`max(${collectionManga.addedAt})`), desc(manga.updatedAt)]
    case 'popular':
      return [desc(manga.popularityScore), asc(manga.id)]
    case 'trending':
      return [desc(manga.trendingScore), asc(manga.id)]
    default: {
      const _exhaustive: never = sort
      return _exhaustive
    }
  }
}
