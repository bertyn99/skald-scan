import {
  UserRole,
  accounts as sharedAccounts,
  sessions as sharedSessions,
  users as sharedUsers,
  verifications as sharedVerifications
} from '@skald-scan/shared'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { bearer } from 'better-auth/plugins'
import { memoryAdapter } from 'better-auth/adapters/memory'
import type { H3Event } from 'h3'

import { type D1Binding, useDrizzle } from './drizzle'

/** Cloudflare KV minimum `expirationTtl` (seconds). */
const KV_MIN_EXPIRATION_TTL_SECONDS = 60

type AuthCloudflareEnv = {
  DB?: D1Binding
  CACHE?: {
    get: (key: string, typeOrOptions?: 'text' | { type?: 'text' | 'json' | 'arrayBuffer' | 'stream' }) => Promise<string | ArrayBuffer | ReadableStream | unknown | null>
    put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>
    delete: (key: string) => Promise<void>
  }
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
  READER_URL?: string
}

const createDatabaseAdapter = (env?: AuthCloudflareEnv) => {
  if (env?.DB) {
    const db = useDrizzle(env.DB)

    return drizzleAdapter(db, {
      provider: 'sqlite',
      schema: {
        users: sharedUsers,
        sessions: sharedSessions,
        accounts: sharedAccounts,
        verifications: sharedVerifications
      }
    })
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('DB binding is required in production — cannot fall back to in-memory auth adapter')
  }
  console.warn('DB binding missing — falling back to in-memory auth adapter (dev/test only)')

  return memoryAdapter({
    users: [],
    sessions: [],
    accounts: [],
    verifications: []
  })
}

export const createAuth = (env?: AuthCloudflareEnv) => {
  const readerUrl = env?.READER_URL ?? process.env.READER_URL ?? 'http://localhost:3001'
  const dashboardUrl = env?.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000'
  const secret = env?.BETTER_AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET
  const useSecureCookies = dashboardUrl.startsWith('https://')

  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('BETTER_AUTH_SECRET is required in production')
  }

  const cache = env?.CACHE

  return betterAuth({
    secret: secret ?? 'dev-only-secret-change-me',
    baseURL: dashboardUrl,
    trustedOrigins: [dashboardUrl, readerUrl],
    database: createDatabaseAdapter(env),
    emailAndPassword: {
      enabled: true
    },
    plugins: [bearer()],
    // Explicit cookie security posture (Better Auth defaults, made visible).
    // SameSite=Lax blocks cross-site POST CSRF; httpOnly prevents JS access;
    // secure requires HTTPS in production.
    advanced: {
      defaultCookieAttributes: {
        sameSite: 'lax',
        secure: useSecureCookies,
        httpOnly: true
      }
      // CSRF check is enabled by default (disableCSRFCheck: false).
      // It validates the Origin header against trustedOrigins above.
    },
    // Rate limiting — KV-backed so it survives across Worker isolates.
    // Without this, in-memory rate limiting is per-Worker-instance and useless
    // on Cloudflare Workers where each request may hit a different isolate.
    rateLimit: {
      enabled: true,
      // Secondary storage falls back gracefully when CACHE binding is absent
      // (tests/dev without KV). Better Auth will use in-memory as a last resort.
      storage: cache ? 'secondary-storage' : 'memory',
      window: 60,
      max: 100,
      customRules: {
        // Tighten brute-force-vulnerable endpoints.
        '/sign-in/email': { window: 60, max: 10 }, // 10 sign-ins/min per IP
        '/sign-up/email': { window: 300, max: 5 }, // 5 sign-ups/5min per IP
        '/forget-password': { window: 60, max: 3 } // 3 resets/min per IP
      }
    },
    ...(cache
      ? {
          secondaryStorage: {
            get: async (key) => {
              const v = await cache.get(`auth:rl:${key}`, 'text')
              return typeof v === 'string' ? v : null
            },
            set: async (key, value, ttl) => {
              const options = ttl
                ? { expirationTtl: Math.max(ttl, KV_MIN_EXPIRATION_TTL_SECONDS) }
                : undefined
              await cache.put(`auth:rl:${key}`, value, options)
            },
            delete: async (key) => { await cache.delete(`auth:rl:${key}`) }
          }
        }
      : {}),
    user: {
      modelName: 'users',
      additionalFields: {
        role: {
          type: [UserRole.Admin, UserRole.Reader],
          required: false,
          defaultValue: UserRole.Reader,
          input: false
        },
        disabled: {
          type: 'boolean',
          required: false,
          input: false
        },
        // Declared so Better Auth includes it in session responses. Updated only via
        // our PUT /api/users/me/preferences endpoint (validated against Language enum).
        preferredLanguage: {
          type: 'string',
          required: false,
          input: false
        }
      }
    },
    session: {
      modelName: 'sessions'
    },
    account: {
      modelName: 'accounts'
    },
    verification: {
      modelName: 'verifications'
    }
  })
}

const getCloudflareEnv = (event: H3Event): AuthCloudflareEnv | undefined => {
  const maybeContext = event.context as {
    cloudflare?: {
      env?: AuthCloudflareEnv
    }
  }

  return maybeContext.cloudflare?.env
}

export const getAuthFromEvent = (event: H3Event) => createAuth(getCloudflareEnv(event))

export const auth = createAuth()

export type DashboardAuth = ReturnType<typeof createAuth>
export type DashboardAuthSession = DashboardAuth['$Infer']['Session']
