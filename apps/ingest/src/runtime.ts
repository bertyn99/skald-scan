import { createD1HttpProxy } from '@skald-scan/ingest/d1-http'
import type { EncodeIngestedPage, IngestEnv } from '@skald-scan/ingest/storage'

import type { IngestRuntimeEnv } from './env.ts'
import { createHttpKvBinding } from './kv.ts'
import { createHttpQueueBinding } from './queue.ts'
import { createR2Binding } from './r2.ts'

export type IngestRuntime = {
  env: IngestEnv
  config: IngestRuntimeEnv
  fetch: typeof fetch
}

export function createIngestRuntime(
  config: IngestRuntimeEnv,
  fetchImpl: typeof fetch = fetch,
  encodeIngestedPage?: EncodeIngestedPage
): IngestRuntime {
  const client = {
    accountId: config.accountId,
    token: config.apiToken,
    fetch: fetchImpl
  }

  return {
    config,
    fetch: fetchImpl,
    env: {
      DB: createD1HttpProxy({
        accountId: config.accountId,
        apiToken: config.apiToken,
        databaseId: config.d1DatabaseId,
        fetch: fetchImpl
      }),
      STORAGE: createR2Binding({
        endpoint: config.r2Endpoint,
        bucket: config.r2Bucket,
        accessKeyId: config.r2AccessKeyId,
        secretAccessKey: config.r2SecretAccessKey
      }),
      CACHE: createHttpKvBinding({
        accountId: config.accountId,
        apiToken: config.apiToken,
        namespaceId: config.kvNamespaceId
      }),
      SYNC_DOWNLOAD_QUEUE: createHttpQueueBinding(client, config.downloadQueueId),
      BETTER_AUTH_URL: config.betterAuthUrl,
      encodeIngestedPage
    }
  }
}
