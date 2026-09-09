import { defineServerAuth } from '@nuxtjs/better-auth/config'

import { createAuthOptions, resolveAuthCloudflareEnv } from './utils/auth'

export default defineServerAuth((ctx) => {
  const env = resolveAuthCloudflareEnv()
  if (process.env.NODE_ENV === 'production' && ctx.requestOrigin && !env?.DB) {
    throw new Error('DB binding is required in production — cannot fall back to in-memory auth adapter')
  }
  // Session lifetime (`expiresIn`, `updateAge`, `cookieCache`) lives in createAuthOptions().
  return createAuthOptions(env, ctx.requestOrigin)
})
