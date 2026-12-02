import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { fileURLToPath } from "node:url"

import { Cache } from "./Cache.ts"
import { DASHBOARD_CRONS } from "./dashboard-scheduled.ts"
import { Database } from "./Db.ts"
import { dashboardNuxtMemo } from "./nuxt-memo.ts"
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
  const r2BucketName = `skald-scan-${stage}-manga`
  const {
    syncControlQueue,
    syncControlDlq,
    syncDownloadQueue
  } = yield* Queues

  const betterAuthSecret = isProd
    ? Config.Redacted("BETTER_AUTH_SECRET")
    : Config.Redacted("BETTER_AUTH_SECRET").pipe(
        Config.withDefault(Redacted.make("dev-only-secret-change-me-please!!"))
      )
  const betterAuthUrl = isProd
    ? Config.String("BETTER_AUTH_URL")
    : Config.String("BETTER_AUTH_URL").pipe(
        Config.withDefault("http://localhost:3000")
      )
  const readerUrl = isProd
    ? Config.String("READER_URL")
    : Config.String("READER_URL").pipe(
        Config.withDefault("http://localhost:3001")
      )
  const seedAdminEmail = isProd
    ? Config.String("SEED_ADMIN_EMAIL")
    : Config.String("SEED_ADMIN_EMAIL").pipe(
        Config.withDefault("admin@skald-scan.test")
      )
  const seedAdminPassword = isProd
    ? Config.Redacted("SEED_ADMIN_PASSWORD")
    : Config.Redacted("SEED_ADMIN_PASSWORD").pipe(
        Config.withDefault(Redacted.make("SkaldAdmin123!"))
      )

  const dashboard = yield* Cloudflare.Website.Nuxt("dashboard", {
    name: `skald-scan-${stage}-dashboard`,
    rootDir,
    memo: dashboardNuxtMemo,
    limits: { cpuMs: 300_000 },
    crons: DASHBOARD_CRONS,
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
      BETTER_AUTH_SECRET: betterAuthSecret,
      NUXT_BETTER_AUTH_SECRET: betterAuthSecret,
      BETTER_AUTH_URL: betterAuthUrl,
      NUXT_PUBLIC_SITE_URL: betterAuthUrl,
      READER_URL: readerUrl,
      SEED_ADMIN_EMAIL: seedAdminEmail,
      SEED_ADMIN_PASSWORD: seedAdminPassword,
      SEED_ADMIN_NAME: Config.String("SEED_ADMIN_NAME").pipe(
        Config.withDefault("Skald Admin")
      ),
      INGEST_SOURCE_PROXY_URL: Config.String("INGEST_SOURCE_PROXY_URL").pipe(
        Config.withDefault("")
      ),
      INGEST_SOURCE_PROXY_SECRET: Config.Redacted("INGEST_SOURCE_PROXY_SECRET").pipe(
        Config.withDefault(Redacted.make(""))
      ),
      R2_BUCKET_NAME: r2BucketName,
      CLOUDFLARE_ACCOUNT_ID: Config.String("CLOUDFLARE_ACCOUNT_ID").pipe(
        Config.withDefault("")
      ),
      CLOUDFLARE_API_TOKEN: Config.Redacted("CLOUDFLARE_API_TOKEN").pipe(
        Config.withDefault(Redacted.make(""))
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

  yield* Cloudflare.Queues.Consumer("sync-control-dlq-consumer", {
    queueId: syncControlDlq.queueId,
    scriptName: dashboard.workerName,
    settings: {
      batchSize: 10,
      maxConcurrency: 2,
      maxRetries: 0
    }
  })

  return dashboard
})
