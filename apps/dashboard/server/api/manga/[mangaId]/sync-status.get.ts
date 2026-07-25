import { ChapterStatus, chapters } from '@skald-scan/shared'
import { and, count, eq, lt } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import {
  getPrimarySourceRow,
  useDrizzle,
  readEventParam,
  requireAuthenticatedSession,
  STUCK_JOB_CUTOFF_MS
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const sync = await getPrimarySourceRow(db, mangaId)

  if (!sync) {
    throw createError({ statusCode: 404, statusMessage: 'Sync status not found for this manga' })
  }

  const statusRows = await db.select({
    status: chapters.status,
    count: count()
  })
    .from(chapters)
    .where(eq(chapters.mangaId, mangaId))
    .groupBy(chapters.status)
    .all()

  const byStatus = new Map(
    statusRows.map(row => [row.status ?? ChapterStatus.Available, Number(row.count) || 0])
  )

  const available = byStatus.get(ChapterStatus.Available) ?? 0
  const processing = byStatus.get(ChapterStatus.Processing) ?? 0
  const unavailable = byStatus.get(ChapterStatus.Unavailable) ?? 0

  const stuckCutoff = new Date(Date.now() - STUCK_JOB_CUTOFF_MS)
  const stuckRow = await db.select({ count: count() })
    .from(chapters)
    .where(and(
      eq(chapters.mangaId, mangaId),
      eq(chapters.status, ChapterStatus.Processing),
      lt(chapters.updatedAt, stuckCutoff)
    ))
    .get()

  const stuckProcessing = Number(stuckRow?.count) || 0

  return {
    ...sync,
    chapterSummary: {
      available,
      processing,
      unavailable,
      stuckProcessing,
      total: available + processing + unavailable
    }
  }
})
