import { chapters, pages, type Page } from '@skald-scan/shared'
import { and, asc, count, eq } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export type PageAdminRow = Pick<Page,
  'pageNumber' | 'r2Key' | 'imageUrl' | 'fileSize' | 'width' | 'height' | 'createdAt'
>

export type PageMediaRow = Pick<Page, 'r2Key' | 'imageUrl'>

export type PageDownloadRow = Pick<Page, 'pageNumber' | 'r2Key'>

function pagesOwnedByManga(mangaId: string, chapterId: string) {
  return and(
    eq(pages.chapterId, chapterId),
    eq(chapters.id, pages.chapterId),
    eq(chapters.mangaId, mangaId)
  )
}

export async function listPagesForChapter(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string
): Promise<PageAdminRow[]> {
  return db.select({
    pageNumber: pages.pageNumber,
    r2Key: pages.r2Key,
    imageUrl: pages.imageUrl,
    fileSize: pages.fileSize,
    width: pages.width,
    height: pages.height,
    createdAt: pages.createdAt
  })
    .from(pages)
    .innerJoin(chapters, eq(chapters.id, pages.chapterId))
    .where(pagesOwnedByManga(mangaId, chapterId))
    .orderBy(asc(pages.pageNumber))
    .all()
}

export async function findPageMedia(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string,
  pageNumber: number
): Promise<PageMediaRow | null> {
  const row = await db.select({ r2Key: pages.r2Key, imageUrl: pages.imageUrl })
    .from(pages)
    .innerJoin(chapters, eq(chapters.id, pages.chapterId))
    .where(and(
      pagesOwnedByManga(mangaId, chapterId),
      eq(pages.pageNumber, pageNumber)
    ))
    .get()
  return row ?? null
}

export async function listPageKeysForChapter(
  db: DrizzleD1Database,
  mangaId: string,
  chapterId: string
): Promise<PageDownloadRow[]> {
  return db.select({ pageNumber: pages.pageNumber, r2Key: pages.r2Key })
    .from(pages)
    .innerJoin(chapters, eq(chapters.id, pages.chapterId))
    .where(pagesOwnedByManga(mangaId, chapterId))
    .orderBy(asc(pages.pageNumber))
    .all()
}

export async function countChapterPages(
  db: DrizzleD1Database,
  chapterId: string
): Promise<number> {
  const row = await db.select({ c: count() })
    .from(pages)
    .where(eq(pages.chapterId, chapterId))
    .get()
  return Number(row?.c ?? 0)
}
