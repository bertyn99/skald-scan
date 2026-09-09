import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'

import {
  AUTH_SESSION_COOKIE_CACHE_MAX_AGE_SECONDS,
  AUTH_SESSION_EXPIRES_IN_SECONDS,
  AUTH_SESSION_UPDATE_AGE_SECONDS,
  captureAuthCloudflareEnv,
  createAuth,
  resetCapturedAuthCloudflareEnv,
  resolveAuthCloudflareEnv
} from '../utils/auth'
import authMiddleware from '../middleware/auth'
import type { AuthCloudflareEnv, DashboardAuthSession } from '../utils/auth'

type MiddlewareEventStub = Partial<Parameters<typeof authMiddleware>[0]> & {
  path: string
  context: Record<string, unknown>
}

describe('auth scaffold', () => {
  it('creates Better Auth instance with role additionalFields and drizzle config', async () => {
    const authInstance = createAuth({})

    expect(authInstance).toBeDefined()
    expect(typeof authInstance.handler).toBe('function')

    expect(authInstance.options.emailAndPassword?.enabled).toBe(true)
    expect(authInstance.options.user?.modelName).toBe('users')
    expect(authInstance.options.session?.modelName).toBe('sessions')
    expect(authInstance.options.session?.expiresIn).toBe(AUTH_SESSION_EXPIRES_IN_SECONDS)
    expect(authInstance.options.session?.updateAge).toBe(AUTH_SESSION_UPDATE_AGE_SECONDS)
    expect(authInstance.options.session?.cookieCache).toEqual({
      enabled: true,
      maxAge: AUTH_SESSION_COOKIE_CACHE_MAX_AGE_SECONDS
    })

    const roleField = authInstance.options.user?.additionalFields?.role
    expect(roleField).toBeDefined()
    expect(roleField?.defaultValue).toBe('reader')
    expect(roleField?.input).toBe(false)
    expect(roleField?.type).toEqual(['admin', 'reader'])

    expect(authInstance.options.database).toBeDefined()
    expect(typeof authInstance.options.database).toBe('function')

    const pluginIds = (authInstance.options.plugins ?? []).map(plugin => plugin.id)
    expect(pluginIds).toContain('bearer')
    expect(pluginIds).toContain('admin')
  })

  it('uses secure cookies only when base URL is https', () => {
    const httpAuth = createAuth({ BETTER_AUTH_URL: 'http://localhost:3000' })
    const httpsAuth = createAuth({ BETTER_AUTH_URL: 'https://dashboard.example.com' })

    expect(httpAuth.options.advanced?.defaultCookieAttributes?.secure).toBe(false)
    expect(httpsAuth.options.advanced?.defaultCookieAttributes?.secure).toBe(true)
    expect(httpAuth.options.trustedOrigins).toEqual(expect.arrayContaining([
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:3001'
    ]))
    expect(httpsAuth.options.trustedOrigins).not.toContain('http://localhost:3000')
  })

  it('middleware skips /api/auth routes', async () => {
    const event = {
      path: '/api/auth/sign-in/email',
      context: {}
    } as MiddlewareEventStub

    await authMiddleware(event as Parameters<typeof authMiddleware>[0])
    expect(event.context.authSession).toBeUndefined()
  })

  it('middleware stores the module session on non-auth routes', async () => {
    const session = { session: { id: 'session-1' }, user: { id: 'user-1', role: 'admin' } }
    const event = {
      path: '/api/manga',
      context: { authSession: session }
    } as MiddlewareEventStub

    await authMiddleware(event as Parameters<typeof authMiddleware>[0])
    expect(event.context.authSession).toEqual(session)
  })

  it('auth session types are inferred from Better Auth config', () => {
    expectTypeOf<DashboardAuthSession>().toHaveProperty('user')
    expectTypeOf<DashboardAuthSession>().toHaveProperty('session')
  })
})

describe('resolveAuthCloudflareEnv', () => {
  afterEach(() => {
    resetCapturedAuthCloudflareEnv()
    delete (globalThis as { __env__?: unknown }).__env__
  })

  it('reads DB from the request event', () => {
    const env = { DB: {} as NonNullable<AuthCloudflareEnv['DB']> }
    const event = { context: { cloudflare: { env } } } as Parameters<typeof resolveAuthCloudflareEnv>[0]

    expect(resolveAuthCloudflareEnv(event)).toBe(env)
  })

  it('reuses captured Worker env when defineServerAuth has no event', () => {
    const env = { DB: {} as NonNullable<AuthCloudflareEnv['DB']> }
    captureAuthCloudflareEnv(env)

    expect(resolveAuthCloudflareEnv()).toBe(env)
  })

  it('falls back to globalThis.__env__ when no event or capture has DB', () => {
    const env = { DB: {} as NonNullable<AuthCloudflareEnv['DB']> }
    ;(globalThis as { __env__?: AuthCloudflareEnv }).__env__ = env

    expect(resolveAuthCloudflareEnv()).toBe(env)
  })
})
