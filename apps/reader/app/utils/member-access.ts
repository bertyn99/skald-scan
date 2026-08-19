export type MemberAccessMode = 'requireMember' | 'guestOk'

export const MEMBER_TOKEN_STATE_KEY = 'auth-token'
export const MEMBER_TOKEN_STORAGE_KEY = 'skald-auth-token'

export type MemberSessionPolicy = {
  isMember: boolean
  requireMember: boolean
  guestOk: true
  authHeaders: Record<string, string>
}

export function memberSessionPolicy(token: string | null | undefined): MemberSessionPolicy {
  const isMember = typeof token === 'string' && token.length > 0
  return {
    isMember,
    requireMember: isMember,
    guestOk: true,
    authHeaders: isMember ? { Authorization: `Bearer ${token}` } : {}
  }
}
