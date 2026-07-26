import { defineEventHandler } from 'h3'

import { listMangaIdsWithoutCategories } from '../../../queries/taxonomy'
import { dispatchSyncQueueMessage, getSyncQueueRuntimeEnvFromEvent } from '../../../utils/sync-queue'
import {
  readEventQuery,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

const CHUNK_SIZE = 25

export default defineEventHandler(async (event) => {
  requireAdminRole(event)
  const query = readEventQuery(event)
  const force = query.force === '1' || query.force === 1 || query.force === true
  const limit = Number(query.limit ?? 500)
  const offset = Number(query.offset ?? 0)

  const db = useDrizzle(event)
  const rows = await listMangaIdsWithoutCategories(db, limit, offset, force)

  const mangaIds = rows.map(r => r.id)
  const env = getSyncQueueRuntimeEnvFromEvent(event)
  const jobIds: string[] = []

  for (let i = 0; i < mangaIds.length; i += CHUNK_SIZE) {
    const chunk = mangaIds.slice(i, i + CHUNK_SIZE)
    const jobId = crypto.randomUUID()
    jobIds.push(jobId)
    await dispatchSyncQueueMessage(env, {
      type: 'backfill-taxonomy',
      jobId,
      mangaIds: chunk
    })
  }

  return {
    chunkCount: jobIds.length,
    enqueued: mangaIds.length,
    jobIds,
    remaining: Math.max(0, limit - mangaIds.length)
  }
})
