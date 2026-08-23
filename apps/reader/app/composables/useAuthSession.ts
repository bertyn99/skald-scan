import { createReaderAuthClient } from '../../lib/auth'
import { dashboardApi } from '~/utils/dashboardApi'

export function useAuthSession() {
  const config = useRuntimeConfig()
  const {
    token,
    isMember,
    authHeaders,
    rememberMember,
    forgetMember,
    requireMember
  } = useMemberAccess()

  const authClient = createReaderAuthClient(config.public.dashboardUrl)
  const user = ref<{ email: string, name?: string | null, role?: string, preferredLanguage?: string } | null>(null)

  async function signIn(email: string, password: string) {
    const result = await authClient.signIn.email({ email, password })
    if (result.error) {
      return { error: result.error.message ?? 'Sign in failed' }
    }
    const bearerToken = (result.data as { token?: string } | undefined)?.token
    if (!bearerToken) {
      return { error: 'Sign in succeeded but no session token was returned' }
    }
    rememberMember(bearerToken)
    await hydrateUser()
    return { error: null }
  }

  async function signUp(email: string, password: string, name?: string) {
    const result = await authClient.signUp.email({
      email,
      password,
      name: name ?? email.split('@')[0] ?? 'Reader'
    })
    if (result.error) {
      return { error: result.error.message ?? 'Sign up failed' }
    }
    const bearerToken = (result.data as { token?: string } | undefined)?.token
    if (!bearerToken) {
      return { error: 'Sign up succeeded but no session token was returned' }
    }
    rememberMember(bearerToken)
    await hydrateUser()
    return { error: null }
  }

  async function signOut() {
    await authClient.signOut()
    forgetMember()
    user.value = null
  }

  async function hydrateUser() {
    if (!requireMember()) {
      user.value = null
      return
    }
    try {
      user.value = await $fetch<{ email: string, name: string | null, role: string, preferredLanguage: string } | { email: string }>(
        dashboardApi('/users/me'),
        { headers: authHeaders.value }
      )
    } catch {
      user.value = null
    }
  }

  if (import.meta.client && requireMember()) {
    hydrateUser()
  }

  return {
    loggedIn: isMember,
    isMember,
    user,
    signIn,
    signUp,
    signOut,
    hydrateUser,
    token
  }
}
