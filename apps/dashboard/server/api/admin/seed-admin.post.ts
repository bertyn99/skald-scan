import { createError, defineEventHandler } from 'h3'
import { runTask } from 'nitropack/runtime'

import { countEnabledAdmins } from '../../queries/auth'
import { normalizeSeedAdminPayload } from '../../seed/credentials'
import { readEventBody, requireAdminRole, useDrizzle } from '../../utils/storage'

type SeedAdminTaskOutcome = {
  result?: string
  userId?: string
  email?: string
  name?: string
  source?: string
}

export default defineEventHandler(async (event) => {
  const db = useDrizzle(event)
  const adminCount = await countEnabledAdmins(db)
  const localDev = import.meta.dev && process.env.NODE_ENV !== 'test'

  // Production: unauthenticated bootstrap only while no enabled admin exists,
  // and never trust request-body credentials during unauthenticated bootstrap.
  // Local alchemy/nuxt: allow the task without a session so first login can be seeded.
  const isUnauthenticatedBootstrap = adminCount === 0 && !localDev
  if (adminCount > 0 && !localDev) {
    await requireAdminRole(event)
  }

  let body: unknown
  if (!isUnauthenticatedBootstrap) {
    try {
      body = await readEventBody(event)
    } catch {
      body = undefined
    }
  }

  const payload = isUnauthenticatedBootstrap ? {} : (normalizeSeedAdminPayload(body) ?? {})

  const outcome: SeedAdminTaskOutcome = await runTask<string>('seed-admin', {
    payload,
    context: event.context
  })

  const result = outcome.result
  if (typeof result === 'string' && result.startsWith('error:')) {
    throw createError({ statusCode: 500, statusMessage: result })
  }
  if (typeof result === 'string' && result.startsWith('skipped:')) {
    throw createError({ statusCode: 503, statusMessage: result })
  }

  return outcome
})
