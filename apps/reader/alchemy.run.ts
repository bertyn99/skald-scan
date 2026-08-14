import * as Alchemy from 'alchemy'
import * as Cloudflare from 'alchemy/Cloudflare'
import * as Effect from 'effect/Effect'
import { fileURLToPath } from 'node:url'

import { Dashboard } from '../dashboard/Stack.ts'
import { stackOptions } from '../../infra/options.ts'
import { Reader } from './Stack.ts'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default Reader.make(
  stackOptions,
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    const isDev = yield* Alchemy.ALCHEMY_DEV

    const dashboardUrl = isDev
      ? (process.env.NUXT_PUBLIC_DASHBOARD_URL ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000')
      : (yield* Dashboard).url

    const readerUrl = isDev
      ? (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? 'http://localhost:3001')
      : (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? 'https://skaldscan.com')

    const site = yield* Cloudflare.Website.Nuxt('reader', {
      name: `skald-scan-${stage}-reader`,
      rootDir,
      ...(isDev
        ? {}
        : {
            domain: 'skaldscan.com',
            nuxt: {
              runtimeConfig: {
                public: {
                  readerUrl,
                  dashboardUrl
                }
              }
            }
          })
    })

    return { url: site.url, workerName: site.workerName }
  })
)
