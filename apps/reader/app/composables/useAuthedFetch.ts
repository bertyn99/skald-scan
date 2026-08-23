/**
 * Provides reactive auth headers and an authed $fetch wrapper that
 * automatically attach the Bearer token from MemberAccess.
 *
 * Usage with useFetch (reactive — re-sends when token changes):
 *   const { authHeaders } = useAuthedFetch()
 *   const { data } = await useFetch(url, { headers: authHeaders })
 *
 * Usage with imperative $fetch:
 *   const { authedFetch } = useAuthedFetch()
 *   await authedFetch(url, { method: 'PUT', body })
 */
export function useAuthedFetch() {
  const { authHeaders } = useMemberAccess()

  function authedFetch<T>(url: string, opts: Record<string, unknown> = {}): Promise<T> {
    return $fetch<T>(url, {
      ...opts,
      headers: {
        ...authHeaders.value,
        ...(opts.headers as Record<string, string> | undefined)
      }
    })
  }

  return { authHeaders, authedFetch }
}
