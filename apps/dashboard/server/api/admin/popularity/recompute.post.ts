import { manga } from '@skald-scan/shared'
import { isNull } from 'drizzle-orm'
import { defineEventHandler } from 'h3'

import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import { recomputeMangaPopularityBatch } from '../../../services/popularity/recompute-manga'
import { invalidateEngagementCaches } from '../../../utils/nitro-cache'
import {
  readEventBody,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

type RecomputeBody = { mangaIds?: string[] }

export default defineEventHandler(async (event) => {
  requireAdminRole(event)
  const body = await readEventBody<RecomputeBody>(event)
  const db = useDrizzle(event)

  let mangaIds = body?.mangaIds
  if (!mangaIds || mangaIds.length === 0) {
    const rows = await db.select({ id: manga.id })
      .from(manga)
      .where(isNull(manga.deletedAt))
      .all()
    mangaIds = rows.map(r => r.id)
  }

  if (mangaIds.length <= 20) {
    const updated = await recomputeMangaPopularityBatch(db, mangaIds)
    await invalidateEngagementCaches()
    return { inline: true, updated }
  }

  const env = getSyncQueueRuntimeEnvFromEvent(event)
  const jobIds: string[] = []
  for (let i = 0; i < mangaIds.length; i += 50) {
    const chunk = mangaIds.slice(i, i + 50)
    const jobId = crypto.randomUUID()
    jobIds.push(jobId)
    await dispatchSyncQueueMessage(env, {
      type: 'recompute-manga-scores',
      jobId,
      mangaIds: chunk
    })
  }

  return { inline: false, jobIds, enqueued: jobIds.length }
})
