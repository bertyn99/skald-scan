import { describe, expect, it } from 'vitest'

import { memberSessionPolicy } from '../../app/utils/member-access'

describe('memberSessionPolicy', () => {
  it('treats a missing Bearer token as Guest', () => {
    expect(memberSessionPolicy(null)).toEqual({
      isMember: false,
      requireMember: false,
      guestOk: true,
      authHeaders: {}
    })
    expect(memberSessionPolicy('')).toEqual({
      isMember: false,
      requireMember: false,
      guestOk: true,
      authHeaders: {}
    })
  })

  it('treats a stored Bearer token as Member', () => {
    expect(memberSessionPolicy('tok-1')).toEqual({
      isMember: true,
      requireMember: true,
      guestOk: true,
      authHeaders: { Authorization: 'Bearer tok-1' }
    })
  })
})
