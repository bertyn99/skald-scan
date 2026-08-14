import * as Effect from "effect/Effect"

import { Cache } from "./infra/Cache.ts"
import { Database } from "./infra/Db.ts"
import { Infra } from "./infra/Stack.ts"
import { Queues } from "./infra/Queues.ts"
import { Storage } from "./infra/Storage.ts"
import { stackOptions } from "./infra/options.ts"

/**
 * Infra composition root (Alchemy v2).
 * Physical `name`/`title` values match v1 (`skald-scan-${stage}-…`) so
 * `alchemy deploy --adopt` takes over live resources instead of creating duplicates.
 */
export default Infra.make(
  stackOptions,
  Effect.gen(function* () {
    const db = yield* Database
    const storage = yield* Storage
    const cache = yield* Cache
    const queues = yield* Queues

    return {
      databaseName: db.databaseName,
      bucketName: storage.bucketName,
      cacheTitle: cache.title,
      syncControlQueue: queues.syncControlQueue.queueName,
      syncControlDlq: queues.syncControlDlq.queueName,
      syncDownloadQueue: queues.syncDownloadQueue.queueName,
      syncDownloadDlq: queues.syncDownloadDlq.queueName
    }
  })
)
