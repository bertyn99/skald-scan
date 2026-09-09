import { ChapterStatus } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { countStuckProcessingChapters, listChapterStatusCounts } from '../../../queries/chapters'
import {
  getPrimarySourceRow,
  useDrizzle,
  readEventParam,
  requireAdminRole,
  STUCK_JOB_CUTOFF_MS
} from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const sync = await getPrimarySourceRow(db, mangaId)

  if (!sync) {
    throw createError({ statusCode: 404, statusMessage: 'Sync status not found for this manga' })
  }

  const statusRows = await listChapterStatusCounts(db, mangaId)

  const byStatus = new Map(
    statusRows.map(row => [row.status ?? ChapterStatus.Available, row.count])
  )

  const available = byStatus.get(ChapterStatus.Available) ?? 0
  const pending = byStatus.get(ChapterStatus.Pending) ?? 0
  const processing = byStatus.get(ChapterStatus.Processing) ?? 0
  const unavailable = byStatus.get(ChapterStatus.Unavailable) ?? 0

  const stuckCutoff = new Date(Date.now() - STUCK_JOB_CUTOFF_MS)
  const stuckProcessing = await countStuckProcessingChapters(db, mangaId, stuckCutoff)

  return {
    ...sync,
    chapterSummary: {
      available,
      pending,
      processing,
      unavailable,
      stuckProcessing,
      total: available + pending + processing + unavailable
    }
  }
})
