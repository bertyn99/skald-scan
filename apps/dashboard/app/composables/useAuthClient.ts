import { createDashboardAuthClient } from '../../lib/auth'

function resolveDashboardBaseUrl(configured: string | undefined, requestOrigin: string): string {
  if (!configured || configured.includes('localhost')) {
    return requestOrigin
  }
  return configured
}

// Composable: returns a Better Auth client wired with an absolute dashboard URL.
// Prefer the live request origin over build-time runtimeConfig so a bad deploy
// env (localhost baked into NUXT_PUBLIC_DASHBOARD_URL) cannot break prod SSR.
export function useAuthClient() {
  if (import.meta.client) {
    return createDashboardAuthClient(window.location.origin)
  }

  try {
    const requestOrigin = useRequestURL().origin
    const config = useRuntimeConfig()
    const configured = config.public.dashboardUrl as string | undefined
    return createDashboardAuthClient(resolveDashboardBaseUrl(configured, requestOrigin))
  } catch {
    const config = useRuntimeConfig()
    const baseURL = (config.public.dashboardUrl as string | undefined) ?? ''
    return createDashboardAuthClient(baseURL)
  }
}
