import {
  UserRole,
  authSchema
} from '@skald-scan/shared'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { admin, bearer } from 'better-auth/plugins'
import { memoryAdapter } from 'better-auth/adapters/memory'
import type { BetterAuthOptions } from 'better-auth'
import type { H3Event } from 'h3'

import {
  dashboardAccessControl,
  dashboardRoles
} from '../../auth/permissions'
import { type D1Binding, useDrizzle } from './drizzle'

/** Cloudflare KV minimum `expirationTtl` (seconds). */
const KV_MIN_EXPIRATION_TTL_SECONDS = 60

/** Session cookie lifetime (seconds). */
export const AUTH_SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7
/** Bump session expiry after this much activity (seconds). Keep <= freshAge. */
export const AUTH_SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24
/** Signed session cookie cache TTL (seconds). Bypass with fetchSession({ force: true }). */
export const AUTH_SESSION_COOKIE_CACHE_MAX_AGE_SECONDS = 5 * 60

/** Module + Alchemy require ≥32 characters; keep the same fallback as infra/Dashboard.ts. */
const DEV_AUTH_SECRET = 'dev-only-secret-change-me-please!!'

const LOCAL_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001'
] as const

export type AuthCloudflareEnv = {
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

  // `defineServerAuth` is evaluated at build/typegen without CF bindings.
  // Runtime requests go through `createAuth` / the first Worker request, which
  // must have `env.DB`. Do not throw here or `nuxt build` fails in CI.
  if (process.env.NODE_ENV !== 'production') {
    console.warn('DB binding missing — falling back to in-memory auth adapter (dev/test only)')
  }

  return memoryAdapter({
    users: [],
    sessions: [],
    accounts: [],
    verifications: []
  })
}

const PROD_READER_URL = 'https://skaldscan.com'
const DEV_DASHBOARD_FALLBACK = 'http://localhost:3000'

function isLocalHost(url: string | undefined): boolean {
  return Boolean(url && (url.includes('localhost') || url.includes('127.0.0.1')))
}

function resolveReaderUrl(configured: string | undefined, requestOrigin?: string): string {
  if (configured && !isLocalHost(configured)) {
    return configured
  }
  if (isLocalHost(requestOrigin)) {
    return 'http://localhost:3001'
  }
  return PROD_READER_URL
}

function uniqueOrigins(origins: string[]): string[] {
  return [...new Set(origins.filter(Boolean))]
}

export type AuthUrlResolution = {
  dashboardUrl: string
  readerUrl: string
}

export function resolveAuthUrls(env?: AuthCloudflareEnv, requestOrigin?: string): AuthUrlResolution {
  const configuredDashboard = env?.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL
  const configuredReader = env?.READER_URL ?? process.env.READER_URL
  return {
    dashboardUrl: configuredDashboard || DEV_DASHBOARD_FALLBACK,
    readerUrl: resolveReaderUrl(configuredReader, requestOrigin)
  }
}

function kvSecondaryStorage(cache: NonNullable<AuthCloudflareEnv['CACHE']>): NonNullable<BetterAuthOptions['secondaryStorage']> {
  return {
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

/**
 * Better Auth options owned by this app. `@nuxtjs/better-auth` injects `secret`
 * and `baseURL` — do not set those here when returning from `defineServerAuth`.
 */
export function createAuthOptions(
  env?: AuthCloudflareEnv,
  requestOrigin?: string
) {
  const { dashboardUrl, readerUrl } = resolveAuthUrls(env, requestOrigin)
  const useSecureCookies = dashboardUrl.startsWith('https://')
  const cache = env?.CACHE

  return {
    trustedOrigins: uniqueOrigins([
      dashboardUrl,
      readerUrl,
      ...(requestOrigin ? [requestOrigin] : []),
      ...(isLocalHost(dashboardUrl) || isLocalHost(requestOrigin)
        ? [...LOCAL_DEV_ORIGINS]
        : [])
    ]),
    database: createDatabaseAdapter(env),
    emailAndPassword: {
      enabled: true
    },
    plugins: [
      bearer(),
      admin({
        ac: dashboardAccessControl as never,
        roles: dashboardRoles,
        defaultRole: UserRole.Reader,
        adminRoles: [UserRole.Admin]
      })
    ],
    // Explicit cookie security posture (Better Auth defaults, made visible).
    // SameSite=Lax blocks cross-site POST CSRF; httpOnly prevents JS access;
    // secure requires HTTPS in production.
    advanced: {
      defaultCookieAttributes: {
        sameSite: 'lax' as const,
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
      storage: cache ? 'secondary-storage' as const : 'memory' as const,
      window: 60,
      max: 100,
      customRules: {
        // Tighten brute-force-vulnerable endpoints.
        '/sign-in/email': { window: 60, max: 10 }, // 10 sign-ins/min per IP
        '/sign-up/email': { window: 300, max: 5 }, // 5 sign-ups/5min per IP
        '/forget-password': { window: 60, max: 3 } // 3 resets/min per IP
      }
    },
    ...(cache ? { secondaryStorage: kvSecondaryStorage(cache) } : {}),
    user: {
      modelName: 'users',
      fields: {
        image: 'imageUrl'
      },
      additionalFields: {
        role: {
          type: [UserRole.Admin, UserRole.Reader] as [typeof UserRole.Admin, typeof UserRole.Reader],
          required: false,
          defaultValue: UserRole.Reader,
          input: false
        },
        disabled: {
          type: 'boolean' as const,
          required: false,
          input: false
        },
        // Declared so Better Auth includes it in session responses. Updated only via
        // our PUT /api/users/me/preferences endpoint (validated against Language enum).
        preferredLanguage: {
          type: 'string' as const,
          required: false,
          input: false
        }
      }
    },
    session: {
      modelName: 'sessions',
      expiresIn: AUTH_SESSION_EXPIRES_IN_SECONDS,
      updateAge: AUTH_SESSION_UPDATE_AGE_SECONDS,
      cookieCache: {
        enabled: true,
        maxAge: AUTH_SESSION_COOKIE_CACHE_MAX_AGE_SECONDS
      }
    },
    account: {
      modelName: 'accounts'
    },
    verification: {
      modelName: 'verifications'
    }
  }
}

export const createAuth = (env?: AuthCloudflareEnv, requestOrigin?: string) => {
  const { dashboardUrl } = resolveAuthUrls(env, requestOrigin)
  const secret = env?.BETTER_AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET

  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('BETTER_AUTH_SECRET is required in production')
  }

  if (!env?.DB && process.env.NODE_ENV === 'production') {
    throw new Error('DB binding is required in production — cannot fall back to in-memory auth adapter')
  }

  return betterAuth({
    secret: secret ?? DEV_AUTH_SECRET,
    baseURL: dashboardUrl,
    ...createAuthOptions(env, requestOrigin)
  })
}

export const getCloudflareAuthEnv = (event: H3Event): AuthCloudflareEnv | undefined => {
  const maybeContext = event.context as {
    cloudflare?: {
      env?: AuthCloudflareEnv
    }
  }

  return maybeContext.cloudflare?.env
}

/** Isolate-stable D1/KV from the last request that had Worker bindings. */
let capturedAuthCloudflareEnv: AuthCloudflareEnv | undefined

export function captureAuthCloudflareEnv(env: AuthCloudflareEnv | undefined): void {
  if (env?.DB) {
    capturedAuthCloudflareEnv = env
  }
}

export function resetCapturedAuthCloudflareEnv(): void {
  capturedAuthCloudflareEnv = undefined
}

function getGlobalAuthEnv(): AuthCloudflareEnv | undefined {
  const globalEnv = (globalThis as { __env__?: AuthCloudflareEnv | Promise<AuthCloudflareEnv> }).__env__
  if (!globalEnv || 'then' in globalEnv) {
    return undefined
  }
  return globalEnv as AuthCloudflareEnv
}

export function resolveAuthCloudflareEnv(event?: H3Event): AuthCloudflareEnv | undefined {
  const fromEvent = event ? getCloudflareAuthEnv(event) : undefined
  if (fromEvent?.DB) {
    return fromEvent
  }
  if (capturedAuthCloudflareEnv?.DB) {
    return capturedAuthCloudflareEnv
  }
  const fromGlobal = getGlobalAuthEnv()
  if (fromGlobal?.DB) {
    return fromGlobal
  }
  return fromEvent ?? capturedAuthCloudflareEnv
}

export type DashboardAuth = ReturnType<typeof createAuth>
export type DashboardAuthSession = DashboardAuth['$Infer']['Session']
