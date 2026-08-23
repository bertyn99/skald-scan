import { createError } from 'h3'

import {
  deleteUserLike,
  getMangaLikeCount,
  getUserLikeRow,
  insertUserLike,
  listUserLikesForMangaIds
} from '../../queries/engagement'
import { assertEngageableManga } from '../../utils/catalog-visibility'
import type { DrizzleD1Database } from '../../utils/drizzle'
import { recomputeMangaPopularity } from '../popularity/recompute-manga'

export async function getLikeStatus(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
) {
  const existing = await getUserLikeRow(db, userId, mangaId)
  const likeCount = await getMangaLikeCount(db, mangaId)
  return { liked: !!existing, likeCount }
}

export async function addLike(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
) {
  await assertEngageableManga(db, mangaId)

  const existing = await getUserLikeRow(db, userId, mangaId)
  if (existing) {
    const likeCount = await getMangaLikeCount(db, mangaId)
    return { liked: true, likeCount }
  }

  await insertUserLike(db, userId, mangaId)
  const snapshot = await recomputeMangaPopularity(db, mangaId)
  return {
    liked: true,
    likeCount: snapshot?.likeCount ?? 0
  }
}

export async function removeLike(
  db: DrizzleD1Database,
  userId: string,
  mangaId: string
) {
  const existing = await getUserLikeRow(db, userId, mangaId)
  if (!existing) {
    const likeCount = await getMangaLikeCount(db, mangaId)
    return { liked: false, likeCount }
  }

  await deleteUserLike(db, userId, mangaId)
  const snapshot = await recomputeMangaPopularity(db, mangaId)
  return {
    liked: false,
    likeCount: snapshot?.likeCount ?? 0
  }
}

export async function batchEngagementStatus(
  db: DrizzleD1Database,
  userId: string,
  mangaIds: string[]
) {
  if (mangaIds.length === 0) {
    return { items: [] as Array<{ mangaId: string, likedByMe: boolean }> }
  }

  const likes = await listUserLikesForMangaIds(db, userId, mangaIds)
  const liked = new Set(likes.map(l => l.mangaId))

  return {
    items: mangaIds.map(mangaId => ({
      mangaId,
      likedByMe: liked.has(mangaId)
    }))
  }
}

export function parseEngagementMangaIds(raw: string, maxBatch: number): string[] {
  const mangaIds = [...new Set(raw.split(',').map(s => s.trim()).filter(Boolean))]
  if (mangaIds.length > maxBatch) {
    throw createError({ statusCode: 400, statusMessage: `mangaIds max ${maxBatch}` })
  }
  return mangaIds
}
