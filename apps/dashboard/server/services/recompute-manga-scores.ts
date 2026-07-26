import { manga } from '@skald-scan/shared'
import { and, eq, inArray, isNull } from 'drizzle-orm'

import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/queue-jobs'
import type { RecomputeMangaScoresQueueMessage } from '../utils/storage'
import type { QueueHandlerEnv } from '../utils/handler-registry'
import { invalidateEngagementCaches } from '../utils/nitro-cache'
import { useDrizzle } from '../utils/drizzle'
import { recomputeMangaPopularityBatch } from './popularity/recompute-manga'

export async function handleRecomputeMangaScores(
  message: RecomputeMangaScoresQueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, { type: 'recompute-manga-scores' }))) {
    return
  }

  const db = useDrizzle(env.DB)
  try {
    const existing = await db.select({ id: manga.id })
      .from(manga)
      .where(and(
        inArray(manga.id, message.mangaIds),
        isNull(manga.deletedAt)
      ))
      .all()

    const updated = await recomputeMangaPopularityBatch(db, existing.map(r => r.id))
    await invalidateEngagementCaches()
    await completeQueueJob(env.DB, message.jobId, { updated })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error)
    throw error
  }
}
