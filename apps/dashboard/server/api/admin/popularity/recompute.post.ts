import { defineEventHandler } from 'h3'

import { listLiveMangaIds } from '../../../queries/manga'

import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import { recomputeMangaPopularityBatch } from '../../../services/popularity/recompute-manga'
import { invalidateEngagementCaches } from '../../../utils/nitro-cache'
import {
  readValidatedBody,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { recomputePopularityBodySchema } from '../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const body = await readValidatedBody(event, recomputePopularityBodySchema)
  const db = useDrizzle(event)

  let mangaIds = body.mangaIds
  if (!mangaIds || mangaIds.length === 0) {
    mangaIds = await listLiveMangaIds(db)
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
