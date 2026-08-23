import {
  MEMBER_TOKEN_STATE_KEY,
  MEMBER_TOKEN_STORAGE_KEY,
  memberSessionPolicy
} from '~/utils/member-access'

export function useMemberAccess() {
  const token = useState<string | null>(MEMBER_TOKEN_STATE_KEY, () => null)

  if (import.meta.client && !token.value) {
    token.value = localStorage.getItem(MEMBER_TOKEN_STORAGE_KEY)
  }

  const policy = computed(() => memberSessionPolicy(token.value))

  function rememberMember(bearerToken: string) {
    token.value = bearerToken
    if (import.meta.client) {
      localStorage.setItem(MEMBER_TOKEN_STORAGE_KEY, bearerToken)
    }
  }

  function forgetMember() {
    token.value = null
    if (import.meta.client) {
      localStorage.removeItem(MEMBER_TOKEN_STORAGE_KEY)
    }
  }

  function requireMember(): boolean {
    return policy.value.requireMember
  }

  function guestOk(): true {
    return policy.value.guestOk
  }

  return {
    token,
    isMember: computed(() => policy.value.isMember),
    authHeaders: computed(() => policy.value.authHeaders),
    requireMember,
    guestOk,
    rememberMember,
    forgetMember
  }
}
