import type { H3Event } from 'h3'

import type { DashboardAuthSession } from '../utils/auth'

declare module 'h3' {
  interface H3EventContext {
    authSession?: DashboardAuthSession | null
  }
}

declare function requireUserSession(
  event: H3Event,
  options?: { user?: { role?: 'admin' | 'reader' | Array<'admin' | 'reader'> } }
): Promise<DashboardAuthSession>

declare function getRequestSession(event: H3Event): Promise<DashboardAuthSession | null>
declare function getUserSession(event: H3Event): Promise<DashboardAuthSession | null>
declare function refreshSessionCookieCache(event: H3Event): Promise<void>

export {}
