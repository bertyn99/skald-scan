export type SeedAdminCredentialSource = {
  SEED_ADMIN_EMAIL?: string
  SEED_ADMIN_PASSWORD?: string
  SEED_ADMIN_NAME?: string
}

export type SeedAdminPayload = {
  email?: string
  password?: string
  name?: string
}

export const DEFAULT_SEED_ADMIN = {
  email: 'admin@skald-scan.test',
  password: 'SkaldAdmin123!',
  name: 'Skald Admin'
} as const

export function normalizeSeedAdminPayload(payload: unknown): SeedAdminPayload | undefined {
  if (!payload || typeof payload !== 'object') {
    return undefined
  }

  const record = payload as Record<string, unknown>
  const source = record.payload && typeof record.payload === 'object'
    ? record.payload as Record<string, unknown>
    : record
  const email = typeof source.email === 'string' ? source.email.trim() : undefined
  const password = typeof source.password === 'string' ? source.password : undefined
  const name = typeof source.name === 'string' ? source.name.trim() : undefined

  if (!email && !password && !name) {
    return undefined
  }

  return { email, password, name }
}

export function resolveSeedAdminCredentials(
  source?: SeedAdminCredentialSource,
  payload?: SeedAdminPayload
) {
  const fromEnv = {
    email: source?.SEED_ADMIN_EMAIL
      ?? process.env.SEED_ADMIN_EMAIL
      ?? DEFAULT_SEED_ADMIN.email,
    password: source?.SEED_ADMIN_PASSWORD
      ?? process.env.SEED_ADMIN_PASSWORD
      ?? DEFAULT_SEED_ADMIN.password,
    name: source?.SEED_ADMIN_NAME
      ?? process.env.SEED_ADMIN_NAME
      ?? DEFAULT_SEED_ADMIN.name
  }

  return {
    email: payload?.email || fromEnv.email,
    password: payload?.password || fromEnv.password,
    name: payload?.name || fromEnv.name
  }
}
