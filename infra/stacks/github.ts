import * as Alchemy from 'alchemy'
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as GitHub from '@alchemy.run/github'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Redacted from 'effect/Redacted'

import { GITHUB_OWNER, GITHUB_REPOSITORY } from '../github-repo.ts'

/**
 * One-shot CI credential stack (Alchemy Cloudflare tutorial part 5).
 *
 * Deploy from a laptop with an elevated profile — not from GitHub Actions:
 *   pnpm deploy:github
 *
 * Uses local state so the admin profile does not need to bootstrap a
 * Cloudflare state-store Worker (that store already backs the app stacks
 * under the day-to-day profile). Admin only needs API-token write + GitHub.
 *
 * Re-run to rotate the token.
 */
export default Alchemy.Stack(
  'github',
  {
    providers: Layer.mergeAll(
      Cloudflare.providers(),
      GitHub.providers()
    ),
    state: Alchemy.localState()
  },
  Effect.gen(function* () {
    const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment

    const apiToken = yield* Cloudflare.ApiToken.AccountApiToken('CIToken', {
      accountId,
      policies: [
        {
          effect: 'allow',
          permissionGroups: [
            'Secrets Store Write',
            'Workers Scripts Write',
            'Workers KV Storage Write',
            'Workers R2 Storage Write',
            'D1 Write',
            'Queues Write',
            'Pages Write',
            'Account Settings Write',
            'Workers Tail Read'
          ],
          resources: {
            [`com.cloudflare.api.account.${accountId}`]: '*'
          }
        }
      ]
    })

    yield* GitHub.Secret('cf-api-token', {
      owner: GITHUB_OWNER,
      repository: GITHUB_REPOSITORY,
      name: 'CLOUDFLARE_API_TOKEN',
      value: apiToken.value
    })

    yield* GitHub.Secret('cf-account-id', {
      owner: GITHUB_OWNER,
      repository: GITHUB_REPOSITORY,
      name: 'CLOUDFLARE_ACCOUNT_ID',
      value: Redacted.make(accountId)
    })
  })
)
