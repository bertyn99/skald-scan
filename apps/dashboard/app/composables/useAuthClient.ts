import { createDashboardAuthClient } from '../../lib/auth'

// Composable: returns a Better Auth client wired with the absolute dashboard
// URL from runtimeConfig. Use this in route middleware and plugins instead of
// importing authClient directly — the bare import has no base URL, which
// breaks SSR fetches ("Failed to parse URL from /api/auth/get-session").
//
// On the client, runtimeConfig.public.dashboardUrl still resolves to the
// configured origin, so the same composable works on both sides.
export function useAuthClient() {
  const config = useRuntimeConfig()
  const baseURL = (config.public.dashboardUrl as string | undefined) ?? ''
  return createDashboardAuthClient(baseURL)
}
