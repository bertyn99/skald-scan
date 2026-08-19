import { createAuthClient } from 'better-auth/client'

import { MEMBER_TOKEN_STORAGE_KEY } from '../app/utils/member-access'

export function createReaderAuthClient(dashboardUrl: string) {
  return createAuthClient({
    baseURL: dashboardUrl,
    basePath: '/api/auth',
    fetchOptions: {
      auth: {
        type: 'Bearer',
        token: () => localStorage.getItem(MEMBER_TOKEN_STORAGE_KEY) ?? ''
      }
    }
  })
}
