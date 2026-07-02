import { defineTask } from 'nitropack/runtime'

import { pruneProcessedJobs } from '../services/prune-processed-jobs'

interface CloudflareTaskContext {
  cloudflare?: {
    env?: {
      DB?: Parameters<typeof import('drizzle-orm/d1')['drizzle']>[0]
    }
  }
}

function parseRetentionDays(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback
  }
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export default defineTask({
  meta: { description: 'Prune old processed_jobs rows (completed + failed retention)' },
  async run({ context }) {
    const ctx = context as CloudflareTaskContext
    const env = ctx.cloudflare?.env

    if (!env?.DB) {
      return { result: 'skipped: missing DB binding' }
    }

    try {
      const result = await pruneProcessedJobs(env.DB, {
        completedRetentionDays: parseRetentionDays(
          process.env.PROCESSED_JOBS_RETENTION_DAYS,
          30
        ),
        failedRetentionDays: parseRetentionDays(
          process.env.PROCESSED_JOBS_FAILED_RETENTION_DAYS,
          90
        ),
      })

      console.info(JSON.stringify({
        level: 'info',
        message: 'prune-processed-jobs completed',
        ...result,
      }))

      return {
        result: `deleted ${result.deletedCompleted} completed, ${result.deletedFailed} failed`,
      }
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        message: 'prune-processed-jobs failed',
        error: String(error),
      }))
      return { result: `error: ${String(error)}` }
    }
  },
})
