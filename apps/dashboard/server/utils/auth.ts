import {
  UserRole,
  authSchema
} from '@skald-scan/shared'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { bearer } from 'better-auth/plugins'
import { memoryAdapter } from 'better-auth/adapters/memory'
import type { H3Event } from 'h3'
import { getRequestURL } from 'h3'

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
      schema: authSchema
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

const PROD_READER_URL = 'https://skaldscan.com'

function resolveAuthBaseUrl(configured: string | undefined, requestOrigin: string, devFallback: string): string {
  if (!configured || configured.includes('localhost')) {
    return requestOrigin.startsWith('http') ? requestOrigin : devFallback
  }
  return configured
}

function resolveReaderUrl(configured: string | undefined, requestOrigin?: string): string {
  if (configured && !configured.includes('localhost')) {
    return configured
  }
  if (requestOrigin?.includes('localhost')) {
    return 'http://localhost:3001'
  }
  return PROD_READER_URL
}

export const createAuth = (env?: AuthCloudflareEnv, requestOrigin?: string) => {
  const devDashboardFallback = 'http://localhost:3000'
  const configuredDashboard = env?.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL
  const configuredReader = env?.READER_URL ?? process.env.READER_URL
  const readerUrl = resolveReaderUrl(configuredReader, requestOrigin)
  const dashboardUrl = requestOrigin
    ? resolveAuthBaseUrl(configuredDashboard, requestOrigin, devDashboardFallback)
    : (configuredDashboard ?? devDashboardFallback)
  const secret = env?.BETTER_AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET
  const useSecureCookies = dashboardUrl.startsWith('https://')

  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('BETTER_AUTH_SECRET is required in production')
  }

  const cache = env?.CACHE

  return betterAuth({
    secret: secret ?? 'dev-only-secret-change-me',
    baseURL: dashboardUrl,
    trustedOrigins: [
      dashboardUrl,
      readerUrl,
      ...(dashboardUrl.includes('localhost') || dashboardUrl.includes('127.0.0.1')
        ? [
            'http://localhost:3000',
            'http://127.0.0.1:3000',
            'http://localhost:3001',
            'http://127.0.0.1:3001'
          ]
        : [])
    ],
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
            get: async (key: string) => {
              const v = await cache.get(`auth:rl:${key}`, 'text')
              return typeof v === 'string' ? v : null
            },
            getAndDelete: async (key: string) => {
              const storageKey = `auth:rl:${key}`
              const v = await cache.get(storageKey, 'text')
              await cache.delete(storageKey)
              return typeof v === 'string' ? v : null
            },
            increment: async (key: string, ttl: number) => {
              const storageKey = `auth:rl:${key}`
              const raw = await cache.get(storageKey, 'text')
              const current = typeof raw === 'string' ? Number.parseInt(raw, 10) : 0
              const next = (Number.isFinite(current) ? current : 0) + 1
              const options = {
                expirationTtl: Math.max(ttl, KV_MIN_EXPIRATION_TTL_SECONDS)
              }
              // Apply TTL on every write: Workers KV has no create-only TTL.
              await cache.put(storageKey, String(next), options)
              return next
            },
            set: async (key: string, value: string, ttl?: number) => {
              const options = ttl
                ? { expirationTtl: Math.max(ttl, KV_MIN_EXPIRATION_TTL_SECONDS) }
                : undefined
              await cache.put(`auth:rl:${key}`, value, options)
            },
            delete: async (key: string) => { await cache.delete(`auth:rl:${key}`) }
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

function getRequestOrigin(event: H3Event): string | undefined {
  if (!event.node?.req) {
    return undefined
  }

  try {
    return getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin
  } catch {
    return undefined
  }
}

export const getAuthFromEvent = (event: H3Event) => {
  return createAuth(getCloudflareEnv(event), getRequestOrigin(event))
}

export type DashboardAuth = ReturnType<typeof createAuth>
export type DashboardAuthSession = DashboardAuth['$Infer']['Session']
