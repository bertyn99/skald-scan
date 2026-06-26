import { UserRole, users } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'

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

  const existing = await db.select({
    id: users.id,
    role: users.role
  })
    .from(users)
    .where(eq(users.email, credentials.email))
    .get()

  if (existing) {
    if (existing.role === UserRole.Admin) {
      return {
        status: 'exists',
        userId: existing.id,
        email: credentials.email
      }
    }

    await db.update(users)
      .set({
        role: UserRole.Admin,
        emailVerified: true,
        updatedAt: new Date()
      })
      .where(eq(users.id, existing.id))

    return {
      status: 'promoted',
      userId: existing.id,
      email: credentials.email
    }
  }

  const signUp = await auth.api.signUpEmail({
    body: {
      name: credentials.name,
      email: credentials.email,
      password: credentials.password
    }
  }).catch((error) => {
    console.error('[seed-admin] signUpEmail failed:', error)
    throw error
  })

  const userId = signUp.user.id

  await db.update(users)
    .set({
      role: UserRole.Admin,
      emailVerified: true,
      updatedAt: new Date()
    })
    .where(eq(users.id, userId))

  return {
    status: 'created',
    userId,
    email: credentials.email
  }
}
