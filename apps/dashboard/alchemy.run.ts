import * as Alchemy from 'alchemy'
import * as Cloudflare from 'alchemy/Cloudflare'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'
import { fileURLToPath } from 'node:url'

import { INFRA_STACK, InfraId } from '../../infra/ids.ts'
import { stackOptions } from '../../infra/options.ts'
import { Queues } from '../../infra/Queues.ts'
import { Infra } from '../../infra/Stack.ts'
import { Dashboard } from './Stack.ts'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default Dashboard.make(
  stackOptions,
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    const isDev = yield* Alchemy.ALCHEMY_DEV

    yield* Infra

    const db = yield* Cloudflare.D1.Database.ref(InfraId.db, { stack: INFRA_STACK })
    const storage = yield* Cloudflare.R2.Bucket.ref(InfraId.storage, { stack: INFRA_STACK })
    const cache = yield* Cloudflare.KV.Namespace.ref(InfraId.cache, { stack: INFRA_STACK })

    // alchemy dev: Queue.ref() resolves live infra queue IDs, which Alchemy
    // treats as Alchemy.remote(). Cloudflare preview sessions cannot produce
    // to a live queue, so mint local simulators instead of binding the live ones.
    const {
      syncControlQueue: syncQueue,
      syncControlDlq: syncDlq,
      syncDownloadQueue,
      syncDownloadDlq
    } = isDev
      ? yield* Queues
      : {
          syncControlQueue: yield* Cloudflare.Queues.Queue.ref(InfraId.syncControlQueue, { stack: INFRA_STACK }),
          syncControlDlq: yield* Cloudflare.Queues.Queue.ref(InfraId.syncControlDlq, { stack: INFRA_STACK }),
          syncDownloadQueue: yield* Cloudflare.Queues.Queue.ref(InfraId.syncDownloadQueue, { stack: INFRA_STACK }),
          syncDownloadDlq: yield* Cloudflare.Queues.Queue.ref(InfraId.syncDownloadDlq, { stack: INFRA_STACK })
        }

    const isProd = stage === 'prod'

    const dashboardUrl = isDev
      ? (process.env.BETTER_AUTH_URL ?? 'http://localhost:3000')
      : isProd
        ? (process.env.BETTER_AUTH_URL ?? 'https://admin.skaldscan.com')
        : (process.env.BETTER_AUTH_URL ?? '')

    const readerUrl = isDev
      ? (process.env.READER_URL ?? 'http://localhost:3001')
      : isProd
        ? (process.env.READER_URL ?? 'https://skaldscan.com')
        : (process.env.READER_URL ?? '')

    const betterAuthSecret = yield* Config.option(Config.redacted('BETTER_AUTH_SECRET'))
    if (isProd && Option.isNone(betterAuthSecret)) {
      throw new Error('BETTER_AUTH_SECRET is required for production dashboard deploys')
    }

    const seedAdminPassword = yield* Config.option(Config.redacted('SEED_ADMIN_PASSWORD'))
    const seedAdminEmail = yield* Config.string('SEED_ADMIN_EMAIL').pipe(
      Config.withDefault('admin@skald-scan.test')
    )
    const seedAdminName = yield* Config.string('SEED_ADMIN_NAME').pipe(
      Config.withDefault('Skald Admin')
    )

    const site = yield* Cloudflare.Website.Nuxt('dashboard', {
      name: `skald-scan-${stage}-dashboard`,
      rootDir,
      limits: { cpuMs: 300_000 },
      // `alchemy dev` has no `--port`. This is the public URL (proxy).
      // https://alchemy.run/cloudflare/frontend/nuxt/#local-dev
      dev: {
        host: 'localhost',
        port: 3000,
        strictPort: true
      },
      nuxt: {
        // https://nuxt.com/docs/4.x/api/nuxt-config#devserver
        devServer: {
          host: 'localhost',
          port: 3000
        },
        ...(isProd
          ? {
              runtimeConfig: {
                public: {
                  dashboardUrl
                }
              }
            }
          : {})
      },
      ...(isProd
        ? {
            domain: 'admin.skaldscan.com'
          }
        : {}),
      env: {
        DB: db,
        STORAGE: storage,
        CACHE: cache,
        SYNC_QUEUE: syncQueue,
        SYNC_DOWNLOAD_QUEUE: syncDownloadQueue,
        BETTER_AUTH_SECRET: Option.getOrElse(
          betterAuthSecret,
          () => Redacted.make(isDev ? 'dev-only-secret-change-me' : `preview-auth-secret-${stage}`)
        ),
        ...(dashboardUrl ? { BETTER_AUTH_URL: dashboardUrl } : {}),
        ...(readerUrl ? { READER_URL: readerUrl } : {}),
        SEED_ADMIN_EMAIL: seedAdminEmail,
        SEED_ADMIN_PASSWORD: Option.getOrElse(seedAdminPassword, () => Redacted.make('SkaldAdmin123!')),
        SEED_ADMIN_NAME: seedAdminName
      }
    })

    yield* Cloudflare.Queues.Consumer('sync-control-consumer', {
      queueId: syncQueue.queueId,
      scriptName: site.workerName,
      deadLetterQueue: syncDlq.queueName,
      settings: {
        batchSize: 1,
        maxConcurrency: 3,
        maxRetries: 3
      }
    })

    yield* Cloudflare.Queues.Consumer('sync-download-consumer', {
      queueId: syncDownloadQueue.queueId,
      scriptName: site.workerName,
      deadLetterQueue: syncDownloadDlq.queueName,
      settings: {
        batchSize: 5,
        maxConcurrency: 20,
        maxRetries: 3
      }
    })

    yield* Cloudflare.Queues.Consumer('sync-control-dlq-consumer', {
      queueId: syncDlq.queueId,
      scriptName: site.workerName,
      settings: {
        batchSize: 10,
        maxConcurrency: 2,
        maxRetries: 0
      }
    })

    yield* Cloudflare.Queues.Consumer('sync-download-dlq-consumer', {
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
