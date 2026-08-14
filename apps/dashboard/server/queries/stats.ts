import { ChapterStatus, chapters, manga, pages } from '@skald-scan/shared'
import { and, count, eq, isNull, ne, sql } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'
import { countDistinctActiveSessionUsers, countUsers } from './auth'

export type AdminCatalogStats = {
  totalManga: number
  totalChapters: number
  totalUsers: number
  activeUsers: number
  totalStorageBytes: number
}

export async function getAdminCatalogStats(
  db: DrizzleD1Database,
  activeSince: Date
): Promise<AdminCatalogStats> {
  const [mangaCount, chapterCount, userCount, activeUsers, storageSum] = await Promise.all([
    db.select({ count: count() }).from(manga).where(isNull(manga.deletedAt)).get(),
    db.select({ count: count() })
      .from(chapters)
      .innerJoin(manga, eq(chapters.mangaId, manga.id))
      .where(and(
        isNull(manga.deletedAt),
        ne(chapters.status, ChapterStatus.Unavailable)
      ))
      .get(),
    countUsers(db),
    countDistinctActiveSessionUsers(db, activeSince),
    db.select({ total: sql<number>`coalesce(sum(${pages.fileSize}), 0)` })
      .from(pages)
      .innerJoin(chapters, eq(pages.chapterId, chapters.id))
      .innerJoin(manga, eq(chapters.mangaId, manga.id))
      .where(and(
        isNull(manga.deletedAt),
        ne(chapters.status, ChapterStatus.Unavailable)
      ))
      .get()
  ])

  return {
    totalManga: Number(mangaCount?.count) || 0,
    totalChapters: Number(chapterCount?.count) || 0,
    totalUsers: userCount,
    activeUsers,
    totalStorageBytes: Number(storageSum?.total) || 0
  }
}
