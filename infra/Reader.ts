import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import { fileURLToPath } from "node:url"

import { Dashboard } from "./Dashboard.ts"
import { readerNuxtMemo } from "./nuxt-memo.ts"

const rootDir = fileURLToPath(new URL("../apps/reader", import.meta.url))

/**
 * Reader Nuxt Worker. No D1/R2/KV/queue bindings — it proxies to dashboard.
 */
export const Reader = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack
  const isDev = yield* Alchemy.ALCHEMY_DEV
  const isProd = stage === "prod"
  const dashboard = yield* Dashboard

  const umamiHost = Config.String("NUXT_PUBLIC_UMAMI_HOST").pipe(
    Config.withDefault("")
  )
  const umamiId = Config.String("NUXT_PUBLIC_UMAMI_ID").pipe(
    Config.withDefault("")
  )
  const umamiEndpoint = umamiHost.pipe(
    Config.map((host) => (host ? `${host.replace(/\/$/, "")}/api/send` : ""))
  )

  return yield* Cloudflare.Website.Nuxt("reader", {
    name: `skald-scan-${stage}-reader`,
    rootDir,
    memo: readerNuxtMemo,
    dev: {
      host: "localhost",
      port: 3001,
      strictPort: true
    },
    ...(isProd ? { domain: "skaldscan.com" } : {}),
    env: {
      NUXT_PUBLIC_UMAMI_HOST: umamiHost,
      NUXT_PUBLIC_UMAMI_ID: umamiId,
      NUXT_PUBLIC_UMAMI_WEBSITE: umamiId,
      NUXT_PUBLIC_UMAMI_ENDPOINT: umamiEndpoint
    },
    ...(!isDev
      ? {
          nuxt: {
            runtimeConfig: {
              public: {
                dashboardUrl: dashboard.url
              }
            }
          }
        }
      : {})
  })
})
