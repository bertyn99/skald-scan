import { defineTask } from 'nitropack/runtime'

import { normalizeSeedAdminPayload, resolveSeedAdminCredentials } from '../seed/credentials'
import { ensureSeedAdmin, type SeedAdminEnv } from '../seed/seed-admin'

async function getTaskEnv(context: { cloudflare?: { env?: SeedAdminEnv } }): Promise<SeedAdminEnv | undefined> {
  if (context.cloudflare?.env?.DB) {
    return context.cloudflare.env
  }

  const globalEnv = (globalThis as { __env__?: SeedAdminEnv | Promise<SeedAdminEnv> }).__env__

  if (!globalEnv) {
    return undefined
  }

  return typeof (globalEnv as Promise<SeedAdminEnv>).then === 'function'
    ? await globalEnv
    : globalEnv
}

export default defineTask({
  meta: {
    description: 'Seed bootstrap admin — no payload: SEED_ADMIN_* env; with payload: { email, password, name? }'
  },
  async run({ payload, context }) {
    const env = await getTaskEnv(context)

    if (!env?.DB) {
      return { result: 'skipped: missing DB binding' }
    }

    const seedPayload = normalizeSeedAdminPayload(payload)

    try {
      const seedResult = await ensureSeedAdmin(env, seedPayload)
      const credentials = resolveSeedAdminCredentials(env, seedPayload)

      return {
        result: seedResult.status,
        userId: seedResult.userId,
        email: seedResult.email,
        name: credentials.name,
        source: seedPayload ? 'payload' : 'default'
      }
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        message: 'seed-admin task failed',
        error: String(error)
      }))
      return { result: `error: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
})
