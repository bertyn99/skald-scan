import * as Alchemy from 'alchemy'
import * as Cloudflare from 'alchemy/Cloudflare'
import * as GitHub from 'alchemy/GitHub'
import * as Output from 'alchemy/Output'
import * as Effect from 'effect/Effect'
import { fileURLToPath } from 'node:url'

import { GITHUB_OWNER, GITHUB_REPOSITORY } from '../../infra/github-repo.ts'
import { previewStackOptions, stackOptions } from '../../infra/options.ts'
import { Dashboard } from '../dashboard/Stack.ts'
import { Reader } from './Stack.ts'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default Reader.make(
  process.env.PULL_REQUEST ? previewStackOptions : stackOptions,
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    const isDev = yield* Alchemy.ALCHEMY_DEV
    const isProd = stage === 'prod'

    const dashboardUrl = isDev
      ? (process.env.NUXT_PUBLIC_DASHBOARD_URL ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000')
      : (yield* Dashboard).url

    const readerUrl = isDev
      ? (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? 'http://localhost:3001')
      : isProd
        ? (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? 'https://skaldscan.com')
        : (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? '')

    const site = yield* Cloudflare.Website.Nuxt('reader', {
      name: `skald-scan-${stage}-reader`,
      rootDir,
      ...(isProd
        ? {
            domain: 'skaldscan.com',
            nuxt: {
              runtimeConfig: {
                public: {
                  readerUrl,
                  dashboardUrl
                }
              }
            }
          }
        : {})
    })

    if (process.env.PULL_REQUEST) {
      yield* GitHub.Comment('preview-comment', {
        owner: GITHUB_OWNER,
        repository: GITHUB_REPOSITORY,
        issueNumber: Number(process.env.PULL_REQUEST),
        body: Output.interpolate`
          ## Preview Deployed

          **Reader:** ${site.url}
          **Dashboard:** ${dashboardUrl}

          Built from commit ${process.env.GITHUB_SHA?.slice(0, 7)}

          ---
          _This comment updates automatically with each push._
        `
      })
    }

    return { url: site.url, workerName: site.workerName }
  })
)
