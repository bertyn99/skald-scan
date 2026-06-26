import { createAuthClient } from 'better-auth/client'

// Factory: build a Better Auth browser-side client against an absolute base URL.
// The base URL MUST be supplied for SSR fetches to work (Node fetch requires
// an absolute URL; the relative "/api/auth" path throws
// "Failed to parse URL from /api/auth/get-session" during SSR).
export function createDashboardAuthClient(baseURL: string) {
  return createAuthClient({
    baseURL,
    basePath: '/api/auth'
  })
}
