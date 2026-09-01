import { defineTask } from 'nitropack/runtime'

import {
  runIngestStorageBenchmark,
  type IngestBenchmarkInput
} from '../utils/ingest-storage-benchmark'
import {
  assertLocalIngestStorageDev,
  normalizeIngestStorageProfile
} from '../utils/ingest-storage-profile'
import { logger } from '../utils/logger'
import type { D1Binding, StorageBucketBinding } from '../utils/storage'

type BenchmarkTaskPayload = IngestBenchmarkInput & {
  customProfiles?: Array<Parameters<typeof normalizeIngestStorageProfile>[0]>
}

interface CloudflareTaskContext {
  cloudflare?: {
    env?: {
      DB?: D1Binding
      STORAGE?: StorageBucketBinding
    }
  }
}

export default defineTask({
  meta: {
    description: 'Benchmark ingest storage profiles (local dev only)'
  },
  async run({ payload, context }) {
    try {
      assertLocalIngestStorageDev()
    } catch (error) {
      return { result: `skipped: ${String(error)}` }
    }

    const input = (payload ?? {}) as BenchmarkTaskPayload
    const ctx = context as CloudflareTaskContext
    const env = ctx.cloudflare?.env

    if (input.persist && !env?.STORAGE) {
      return { result: 'skipped: missing STORAGE binding' }
    }
    if (input.chapter && !env?.DB) {
      return { result: 'skipped: missing DB binding' }
    }

    try {
      const benchmark = await runIngestStorageBenchmark(
        {
          ...input,
          customProfiles: input.customProfiles?.map(profile => normalizeIngestStorageProfile(profile))
        },
        {
          db: env?.DB,
          storage: env?.STORAGE
        }
      )
      return {
        result: `benchmarked ${benchmark.pages.length} page(s) across ${benchmark.summary.profiles.length} profile(s)`,
        benchmark
      }
    } catch (error) {
      logger.error('ingest-storage-benchmark task failed', { error: String(error) })
      return { result: `error: ${String(error)}` }
    }
  }
})
