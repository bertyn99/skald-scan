import { defineTask } from 'nitropack/runtime'

import { maintainPopularity } from '../services/maintain-popularity'
import { useDrizzle } from '../utils/drizzle'
import { logger } from '../utils/logger'

export default defineTask({
  meta: {
    name: 'maintain-popularity',
    description: 'Batch trending scores, seed decay, and boost expiry'
  },
  async run({ context }) {
    const event = context as { cloudflare?: { env?: { DB?: unknown } } }
    const dbBinding = event.cloudflare?.env?.DB
    if (!dbBinding) {
      logger.warn('maintain-popularity: no DB binding')
      return { result: 'skipped' }
    }

    const db = useDrizzle(dbBinding as Parameters<typeof useDrizzle>[0])
    const result = await maintainPopularity(db)
    logger.info('maintain-popularity complete', result)
    return {
      result: `trending ${result.trendingUpdated}, cooled ${result.cooled}, decay ${result.decayUpdated}${result.truncated ? ', truncated' : ''}`
    }
  }
})
