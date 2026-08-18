import { getUnseededMangaRow } from '../queries/popularity'

import { claimQueueJob, completeQueueJob, failQueueJob } from '../utils/queue-jobs'
import type { RefreshSourceSeedQueueMessage } from '../utils/storage'
import type { QueueHandlerEnv } from '../utils/handler-registry'
import { useDrizzle } from '../utils/drizzle'
import { getSources } from '../utils/sources'
import { applyTaxonomyFromImport } from './popularity/taxonomy-write'

export async function handleRefreshSourceSeed(
  message: RefreshSourceSeedQueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  if (!(await claimQueueJob(env.DB, message.jobId, { type: 'refresh-source-seed' }))) {
    return
  }

  const db = useDrizzle(env.DB)
  try {
    const row = await getUnseededMangaRow(db, message.mangaId)

    if (!row || (row.sourceSeedScore ?? 0) > 0) {
      await completeQueueJob(env.DB, message.jobId, { skipped: true, reason: 'already_seeded' })
      return
    }

    const sourceManga = await getSources().listing({
      sourceId: message.sourceId,
      listingId: message.sourceMangaId
    }).manga()

    await applyTaxonomyFromImport(db, message.mangaId, {
      tags: sourceManga.tags,
      originFormat: sourceManga.originFormat ?? undefined,
      isWebtoon: sourceManga.isWebtoon ?? undefined,
      contentRating: sourceManga.contentRating ?? undefined,
      popularity: sourceManga.popularity,
      canonicalOriginalLang: null,
      sourceId: message.sourceId
    })

    await completeQueueJob(env.DB, message.jobId, { mangaId: message.mangaId })
  } catch (error) {
    await failQueueJob(env.DB, message.jobId, error, { mangaId: message.mangaId })
    throw error
  }
}
