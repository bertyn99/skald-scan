import { createReaderAuthClient } from '../../lib/auth'

export function useAuthSession() {
  const config = useRuntimeConfig()
  const token = useState<string | null>('auth-token', () => null)

  if (import.meta.client && !token.value) {
    token.value = localStorage.getItem('skald-auth-token')
  }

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
    token.value = bearerToken
    localStorage.setItem('skald-auth-token', bearerToken)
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
    token.value = bearerToken
    localStorage.setItem('skald-auth-token', bearerToken)
    await hydrateUser()
    return { error: null }
  }

  async function signOut() {
    await authClient.signOut()
    token.value = null
    user.value = null
    localStorage.removeItem('skald-auth-token')
  }

  async function hydrateUser() {
    if (!token.value) {
      user.value = null
      return
    }
    try {
      user.value = await $fetch<{ email: string, name: string | null, role: string, preferredLanguage: string } | { email: string }>(
        dashboardApi('/users/me'),
        { headers: { Authorization: `Bearer ${token.value}` } }
      )
    } catch {
      user.value = null
    }
  }

  // Hydrate user on client-side load if token already exists
  if (import.meta.client && token.value) {
    hydrateUser()
  }

  const loggedIn = computed(() => !!token.value)
  return { loggedIn, user, signIn, signUp, signOut, hydrateUser, token }
}
