import { chapters, ChapterStatus } from '@skald-scan/shared'
import { and, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  cancelQueueJob,
  getDatabaseFromEvent,
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const jobId = readEventParam(event, 'jobId')
  if (!jobId) {
    throw createError({ statusCode: 400, statusMessage: 'jobId is required' })
  }

  const db = useDrizzle(event)
  const result = await cancelQueueJob(getDatabaseFromEvent(event), jobId)

  if (!result.ok) {
    if (result.reason === 'not_found') {
      throw createError({ statusCode: 404, statusMessage: 'Job not found' })
    }
    throw createError({
      statusCode: 409,
      statusMessage: 'Only processing jobs can be cancelled'
    })
  }

  let chapterReleased = false
  if (result.metadata.chapterId) {
    const updateResult = await db.update(chapters)
      .set({ status: ChapterStatus.Unavailable })
      .where(and(
        eq(chapters.id, result.metadata.chapterId),
        eq(chapters.status, ChapterStatus.Processing)
      ))

    const changes = updateResult.meta?.changes ?? updateResult.meta?.rows_written ?? 0
    chapterReleased = changes > 0
  }

  return {
    jobId,
    status: 'cancelled' as const,
    chapterId: result.metadata.chapterId ?? null,
    mangaId: result.metadata.mangaId ?? null,
    chapterReleased
  }
})
