import { defineClientAuth } from '@nuxtjs/better-auth/config'
import { useRuntimeConfig } from 'nuxt/app'

import { MEMBER_TOKEN_STORAGE_KEY } from './utils/member-access'

function resolveDashboardAuthUrl(): string {
  try {
    const dashboardUrl = useRuntimeConfig().public.dashboardUrl
    if (typeof dashboardUrl === 'string' && dashboardUrl.length > 0) {
      return dashboardUrl
    }
  } catch {
    // Evaluated outside a Nuxt instance (module typegen).
  }

  return process.env.NUXT_PUBLIC_DASHBOARD_URL
    ?? process.env.BETTER_AUTH_URL
    ?? 'http://localhost:3000'
}

export default defineClientAuth(() => ({
  baseURL: resolveDashboardAuthUrl(),
  fetchOptions: {
    auth: {
      type: 'Bearer',
      token: () => {
        if (!import.meta.client) {
          return ''
        }
        return localStorage.getItem(MEMBER_TOKEN_STORAGE_KEY) ?? ''
      }
    }
  }
}))
