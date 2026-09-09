import { defineEventHandler } from 'h3'

import { listUnseededMangaSources } from '../../../queries/popularity'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import {
  getValidatedQuery,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'
import { backfillSeedsQuerySchema } from '../../../schemas/query'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const query = await getValidatedQuery(event, backfillSeedsQuerySchema)
  const limit = query.limit
  const offset = query.offset

  const db = useDrizzle(event)
  const rows = await listUnseededMangaSources(db, limit, offset)

  const env = getSyncQueueRuntimeEnvFromEvent(event)
  const jobIds: string[] = []

  for (const row of rows) {
    const jobId = crypto.randomUUID()
    jobIds.push(jobId)
    await dispatchSyncQueueMessage(env, {
      type: 'refresh-source-seed',
      jobId,
      mangaId: row.mangaId,
      sourceId: row.sourceId,
      sourceMangaId: row.sourceMangaId
    })
  }

  return {
    enqueued: jobIds.length,
    remaining: Math.max(0, limit - jobIds.length),
    jobIds
  }
})
