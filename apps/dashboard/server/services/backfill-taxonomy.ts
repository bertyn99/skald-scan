import { manga } from '@skald-scan/shared'
import { and, eq, inArray, isNull } from 'drizzle-orm'

import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/queue-jobs'
import type { BackfillTaxonomyQueueMessage } from '../utils/storage'
import type { QueueHandlerEnv } from '../utils/handler-registry'
import { useDrizzle } from '../utils/drizzle'
import { invalidateDiscoverCache } from '../utils/nitro-cache'
import { backfillTaxonomyForManga } from './popularity/taxonomy-write'

export async function handleBackfillTaxonomy(
  message: BackfillTaxonomyQueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, { type: 'backfill-taxonomy' }))) {
    return
  }

  const db = useDrizzle(env.DB)
  try {
    let contentRatingChanged = false
    for (const mangaId of message.mangaIds) {
      const result = await backfillTaxonomyForManga(db, mangaId)
      if (result.contentRatingChanged) contentRatingChanged = true
    }

    if (contentRatingChanged) {
      await invalidateDiscoverCache()
    }

    await completeQueueJob(env.DB, message.jobId, {
      processed: message.mangaIds.length,
      contentRatingChanged
    })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}
