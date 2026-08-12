import { chapters, readingProgress } from '@skald-scan/shared'
import type { UpsertProgressRequest } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  useDrizzle,
  readEventBody,
  requireAuthenticatedSession
} from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const body = await readEventBody<UpsertProgressRequest>(event)
  const { mangaId, chapterId, lastPageRead, read, scrollPosition, deviceLabel } = body

  if (!mangaId || !chapterId || typeof lastPageRead !== 'number') {
    throw createError({ statusCode: 400, statusMessage: 'mangaId, chapterId, and lastPageRead are required' })
  }

  const db = useDrizzle(event)

  const chapter = await db.select({ id: chapters.id })
    .from(chapters)
    .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
    .get()

  if (!chapter) {
    throw createError({ statusCode: 400, statusMessage: 'Chapter does not belong to manga' })
  }

  // Missing client timestamp → epoch so existing server rows win the stale check.
  const clientUpdatedAt = body.updatedAt ? new Date(body.updatedAt) : new Date(0)

  // Stale-client guard: if the server already has a newer entry for this
  // (user, chapter) pair, skip the overwrite entirely. Offline clients with an
  // older local timestamp must not clobber newer server data.
  const existing = await db.select({
    chapterId: readingProgress.chapterId,
    lastPageRead: readingProgress.lastPageRead,
    scrollPosition: readingProgress.scrollPosition,
    deviceLabel: readingProgress.deviceLabel,
    updatedAt: readingProgress.updatedAt
  })
    .from(readingProgress)
    .where(and(eq(readingProgress.userId, userId), eq(readingProgress.chapterId, chapterId)))
    .get()

  if (existing && existing.updatedAt !== null && existing.updatedAt > clientUpdatedAt) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict — server has newer progress',
      data: {
        chapterId: existing.chapterId,
        lastPageRead: existing.lastPageRead,
        scrollPosition: existing.scrollPosition,
        deviceLabel: existing.deviceLabel,
        updatedAt: existing.updatedAt
      }
    })
  }

  // Atomic upsert on the (userId, chapterId) unique index. Eliminates the
  // SELECT-then-INSERT/UPDATE race the previous implementation had.
  const [result] = await db.insert(readingProgress)
    .values({
      id: crypto.randomUUID(),
      userId,
      mangaId,
      chapterId,
      lastPageRead,
      read,
      scrollPosition,
      deviceLabel,
      lastReadAt: new Date()
    })
    .onConflictDoUpdate({
      target: [readingProgress.userId, readingProgress.chapterId],
      set: {
        mangaId,
        lastPageRead,
        read,
        scrollPosition,
        deviceLabel,
        lastReadAt: new Date()
      }
    })
    .returning({ updatedAt: readingProgress.updatedAt })

  if (!result) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to upsert progress' })
  }

  return { success: true, updatedAt: result.updatedAt }
})
