import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { fileURLToPath } from "node:url"

import { INFRA_STACK, InfraId } from "../../infra/ids.ts"
import { stackOptions } from "../../infra/options.ts"
import { Infra } from "../../infra/Stack.ts"
import { Dashboard } from "./Stack.ts"

const rootDir = fileURLToPath(new URL(".", import.meta.url))

export default Dashboard.make(
  stackOptions,
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    const isDev = yield* Alchemy.ALCHEMY_DEV

    yield* Infra

    const db = yield* Cloudflare.D1.Database.ref(InfraId.db, { stack: INFRA_STACK })
    const storage = yield* Cloudflare.R2.Bucket.ref(InfraId.storage, { stack: INFRA_STACK })
    const cache = yield* Cloudflare.KV.Namespace.ref(InfraId.cache, { stack: INFRA_STACK })
    const syncQueue = yield* Cloudflare.Queues.Queue.ref(InfraId.syncControlQueue, { stack: INFRA_STACK })
    const syncDlq = yield* Cloudflare.Queues.Queue.ref(InfraId.syncControlDlq, { stack: INFRA_STACK })
    const syncDownloadQueue = yield* Cloudflare.Queues.Queue.ref(InfraId.syncDownloadQueue, { stack: INFRA_STACK })
    const syncDownloadDlq = yield* Cloudflare.Queues.Queue.ref(InfraId.syncDownloadDlq, { stack: INFRA_STACK })

    const dashboardUrl = isDev
      ? (process.env.BETTER_AUTH_URL ?? "http://localhost:3000")
      : (process.env.BETTER_AUTH_URL ?? "https://admin.skaldscan.com")

    const readerUrl = isDev
      ? (process.env.READER_URL ?? "http://localhost:3001")
      : (process.env.READER_URL ?? "https://skaldscan.com")

    const betterAuthSecret = process.env.BETTER_AUTH_SECRET
    if (!isDev && !betterAuthSecret) {
      throw new Error("BETTER_AUTH_SECRET is required for non-local dashboard deploys")
    }

    const seedAdminPassword = process.env.SEED_ADMIN_PASSWORD
    if (!isDev && !seedAdminPassword) {
      throw new Error("SEED_ADMIN_PASSWORD is required for non-local dashboard deploys")
    }

    const site = yield* Cloudflare.Website.Nuxt("dashboard", {
      name: `skald-scan-${stage}-dashboard`,
      rootDir,
      limits: { cpuMs: 300_000 },
      ...(isDev
        ? {}
        : {
            domain: "admin.skaldscan.com",
            nuxt: {
              runtimeConfig: {
                public: {
                  dashboardUrl
                }
              }
            }
          }),
      env: {
        DB: db,
        STORAGE: storage,
        CACHE: cache,
        SYNC_QUEUE: syncQueue,
        SYNC_DOWNLOAD_QUEUE: syncDownloadQueue,
        BETTER_AUTH_SECRET: Redacted.make(betterAuthSecret ?? "dev-only-secret-change-me"),
        BETTER_AUTH_URL: dashboardUrl,
        READER_URL: readerUrl,
        SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL ?? "admin@skald-scan.test",
        SEED_ADMIN_PASSWORD: Redacted.make(seedAdminPassword ?? "SkaldAdmin123!"),
        SEED_ADMIN_NAME: process.env.SEED_ADMIN_NAME ?? "Skald Admin"
      }
    })

    yield* Cloudflare.Queues.Consumer("sync-control-consumer", {
      queueId: syncQueue.queueId,
      scriptName: site.workerName,
      deadLetterQueue: syncDlq.queueName,
      settings: {
        batchSize: 1,
        maxConcurrency: 3,
        maxRetries: 3
      }
    })

    yield* Cloudflare.Queues.Consumer("sync-download-consumer", {
      queueId: syncDownloadQueue.queueId,
      scriptName: site.workerName,
      deadLetterQueue: syncDownloadDlq.queueName,
      settings: {
        batchSize: 5,
        maxConcurrency: 20,
        maxRetries: 3
      }
    })

    yield* Cloudflare.Queues.Consumer("sync-control-dlq-consumer", {
      queueId: syncDlq.queueId,
      scriptName: site.workerName,
      settings: {
        batchSize: 10,
        maxConcurrency: 2,
        maxRetries: 0
      }
    })

    yield* Cloudflare.Queues.Consumer("sync-download-dlq-consumer", {
      queueId: syncDownloadDlq.queueId,
      scriptName: site.workerName,
      settings: {
        batchSize: 10,
        maxConcurrency: 2,
        maxRetries: 0
      }
    })

    return { url: site.url, workerName: site.workerName }
  })
)
