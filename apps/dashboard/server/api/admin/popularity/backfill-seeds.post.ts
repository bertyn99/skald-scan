import { defineEventHandler } from 'h3'

import { listUnseededMangaSources } from '../../../queries/popularity'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import {
  readEventQuery,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

const MAX_ENQUEUE = 20

export default defineEventHandler(async (event) => {
  requireAdminRole(event)
  const query = readEventQuery(event)
  const limit = Math.min(MAX_ENQUEUE, Number(query.limit ?? MAX_ENQUEUE))
  const offset = Number(query.offset ?? 0)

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
