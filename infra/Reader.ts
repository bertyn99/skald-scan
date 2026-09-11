import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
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
