/**
 * Reader Bearer session glue.
 *
 * Pages and components should read session state from `useUserSession()`.
 * Sign-in/up must store the dashboard Bearer token before `fetchSession()`,
 * so `useSignIn()` is not used here — its success hook refreshes the session
 * first, which would call get-session with an empty token.
 */
export function useAuthSession() {
  const { rememberMember, forgetMember, token } = useMemberAccess()
  const { user, loggedIn, ready, signOut: signOutSession, fetchSession } = useUserSession()
  const authClient = useAuthClient()

  async function signIn(email: string, password: string) {
    if (!authClient) {
      return { error: 'Auth client unavailable' }
    }
    const result = await authClient.signIn.email({ email, password })
    if (result.error) {
      return { error: result.error.message ?? 'Sign in failed' }
    }
    const bearerToken = readReturnedBearerToken(result)
    if (!bearerToken) {
      return { error: 'Sign in succeeded but no session token was returned' }
    }
    rememberMember(bearerToken)
    await fetchSession({ force: true })
    return { error: null }
  }

  async function signUp(email: string, password: string, name?: string) {
    if (!authClient) {
      return { error: 'Auth client unavailable' }
    }
    const result = await authClient.signUp.email({
      email,
      password,
      name: name ?? email.split('@')[0] ?? 'Reader'
    })
    if (result.error) {
      return { error: result.error.message ?? 'Sign up failed' }
    }
    const bearerToken = readReturnedBearerToken(result)
    if (!bearerToken) {
      return { error: 'Sign up succeeded but no session token was returned' }
    }
    rememberMember(bearerToken)
    await fetchSession({ force: true })
    return { error: null }
  }

  async function signOut() {
    try {
      await signOutSession()
    } finally {
      forgetMember()
    }
  }

  return {
    loggedIn,
    ready,
    user,
    signIn,
    signUp,
    signOut,
    fetchSession,
    token
  }
}

function readReturnedBearerToken(result: unknown): string | null {
  if (!result || typeof result !== 'object') {
    return null
  }
  const token = (result as { data?: { token?: unknown } }).data?.token
  if (typeof token !== 'string' || token.length === 0) {
    return null
  }
  return token
}
