import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { fileURLToPath } from "node:url"

import { Cache } from "./Cache.ts"
import { Database } from "./Db.ts"
import { Queues } from "./Queues.ts"
import { Storage } from "./Storage.ts"

const rootDir = fileURLToPath(new URL("../apps/dashboard", import.meta.url))

/**
 * Dashboard Nuxt Worker plus the queue consumers that run on it.
 * Bindings stay on this Worker — the reader is a proxy and does not get them.
 */
export const Dashboard = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack
  const isProd = stage === "prod"

  const db = yield* Database
  const storage = yield* Storage
  const cache = yield* Cache
  const {
    syncControlQueue,
    syncControlDlq,
    syncDownloadQueue,
    syncDownloadDlq
  } = yield* Queues

  const dashboard = yield* Cloudflare.Website.Nuxt("dashboard", {
    name: `skald-scan-${stage}-dashboard`,
    rootDir,
    limits: { cpuMs: 300_000 },
    dev: {
      host: "localhost",
      port: 3000,
      strictPort: true
    },
    ...(isProd ? { domain: "admin.skaldscan.com" } : {}),
    env: {
      DB: db,
      STORAGE: storage,
      CACHE: cache,
      SYNC_QUEUE: syncControlQueue,
      SYNC_DOWNLOAD_QUEUE: syncDownloadQueue,
      BETTER_AUTH_SECRET: Config.redacted("BETTER_AUTH_SECRET").pipe(
        Config.withDefault(Redacted.make("dev-only-secret-change-me-please!!"))
      ),
      BETTER_AUTH_URL: Config.string("BETTER_AUTH_URL").pipe(
        Config.withDefault("http://localhost:3000")
      ),
      READER_URL: Config.string("READER_URL").pipe(
        Config.withDefault("http://localhost:3001")
      ),
      SEED_ADMIN_EMAIL: Config.string("SEED_ADMIN_EMAIL").pipe(
        Config.withDefault("admin@skald-scan.test")
      ),
      SEED_ADMIN_PASSWORD: Config.redacted("SEED_ADMIN_PASSWORD").pipe(
        Config.withDefault(Redacted.make("SkaldAdmin123!"))
      ),
      SEED_ADMIN_NAME: Config.string("SEED_ADMIN_NAME").pipe(
        Config.withDefault("Skald Admin")
      )
    }
  })

  yield* Cloudflare.Queues.Consumer("sync-control-consumer", {
    queueId: syncControlQueue.queueId,
    scriptName: dashboard.workerName,
    deadLetterQueue: syncControlDlq.queueName,
    settings: {
      batchSize: 1,
      maxConcurrency: 3,
      maxRetries: 3
    }
  })

  yield* Cloudflare.Queues.Consumer("sync-download-consumer", {
    queueId: syncDownloadQueue.queueId,
    scriptName: dashboard.workerName,
    deadLetterQueue: syncDownloadDlq.queueName,
    settings: {
      batchSize: 5,
      maxConcurrency: 20,
      maxRetries: 3
    }
  })

  yield* Cloudflare.Queues.Consumer("sync-control-dlq-consumer", {
    queueId: syncControlDlq.queueId,
    scriptName: dashboard.workerName,
    settings: {
      batchSize: 10,
      maxConcurrency: 2,
      maxRetries: 0
    }
  })

  yield* Cloudflare.Queues.Consumer("sync-download-dlq-consumer", {
    queueId: syncDownloadDlq.queueId,
    scriptName: dashboard.workerName,
    settings: {
      batchSize: 10,
      maxConcurrency: 2,
      maxRetries: 0
    }
  })

  return dashboard
})
