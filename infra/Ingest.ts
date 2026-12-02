import * as Alchemy from 'alchemy'
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import { fileURLToPath } from 'node:url'

import { Cache } from './Cache.ts'
import { Database } from './Db.ts'
import { Queues } from './Queues.ts'
import { Storage } from './Storage.ts'

const workerMain = fileURLToPath(new URL('../apps/ingest/src/worker.ts', import.meta.url))

/**
 * Ingest Worker — classic fetch/queue entry (no `alchemy/Cloudflare` in the
 * Worker bundle). Consumers are explicit Alchemy Queue resources, same as
 * dashboard control-queue wiring.
 *
 * `consumeQueueMessages` is not used here: bundling `alchemy/Cloudflare`
 * into the Worker pulls Node-only AWS credential providers and fails Rolldown.
 */
export const Ingest = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  const db = yield* Database
  const storage = yield* Storage
  const cache = yield* Cache
  const { syncDownloadQueue, syncDownloadDlq } = yield* Queues

  const ingest = yield* Cloudflare.Worker('ingest', {
    name: `skald-scan-${stage}-ingest`,
    main: workerMain,
    limits: { cpuMs: 300_000 },
    env: {
      DB: db,
      STORAGE: storage,
      CACHE: cache,
      SYNC_DOWNLOAD_QUEUE: syncDownloadQueue,
      BETTER_AUTH_URL: Config.String('BETTER_AUTH_URL').pipe(
        Config.withDefault('http://localhost:3000')
      )
    }
  })

  yield* Cloudflare.Queues.Consumer('sync-download-consumer', {
    queueId: syncDownloadQueue.queueId,
    scriptName: ingest.workerName,
    deadLetterQueue: syncDownloadDlq.queueName,
    settings: {
      batchSize: 1,
      maxConcurrency: 10,
      maxRetries: 3
    }
  })

  yield* Cloudflare.Queues.Consumer('sync-download-dlq-consumer', {
    queueId: syncDownloadDlq.queueId,
    scriptName: ingest.workerName,
    settings: {
      batchSize: 10,
      maxConcurrency: 2,
      maxRetries: 0
    }
  })

  return ingest
})
