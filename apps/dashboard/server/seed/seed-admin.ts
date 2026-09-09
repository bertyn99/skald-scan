import { UserRole } from '@skald-scan/shared'

import { findUserByEmail, promoteUserToAdmin } from '../queries/auth'
import { type D1Binding, useDrizzle } from '../utils/drizzle'
import { createAuth } from '../utils/auth'
import { type SeedAdminCredentialSource, type SeedAdminPayload, resolveSeedAdminCredentials } from './credentials'

export type SeedAdminEnv = SeedAdminCredentialSource & {
  DB: D1Binding
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
  READER_URL?: string
}

export type SeedAdminResult = {
  status: 'created' | 'exists' | 'promoted'
  userId: string
  email: string
}

export async function ensureSeedAdmin(
  env: SeedAdminEnv,
  payload?: SeedAdminPayload
): Promise<SeedAdminResult> {
  const credentials = resolveSeedAdminCredentials(env, payload)
  const db = useDrizzle(env.DB)
  const auth = createAuth(env)

  const existing = await findUserByEmail(db, credentials.email)

  if (existing) {
    if (existing.role === UserRole.Admin) {
      return {
        status: 'exists',
        userId: existing.id,
        email: credentials.email
      }
    }

    await promoteUserToAdmin(db, existing.id)

    return {
      status: 'promoted',
      userId: existing.id,
      email: credentials.email
    }
  }

  const signUpEmail = auth.api.signUpEmail as unknown as (args: {
    body: { name: string, email: string, password: string }
  }) => Promise<{ user: { id: string } }>

  const signUp = await signUpEmail({
    body: {
      name: credentials.name,
      email: credentials.email,
      password: credentials.password
    }
  }).catch((error: unknown) => {
    console.error('[seed-admin] signUpEmail failed:', error)
    throw error
  })

  const userId = signUp.user.id

  await promoteUserToAdmin(db, userId)

  return {
    status: 'created',
    userId,
    email: credentials.email
  }
}
