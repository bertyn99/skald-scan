import { describe, expect, it } from 'vitest'

import { UserRole } from '@skald-scan/shared'

import { hasDashboardAdminPermission } from '../../auth/permissions'

describe('hasDashboardAdminPermission', () => {
  it('grants the dashboard console to the admin role', () => {
    expect(hasDashboardAdminPermission(UserRole.Admin)).toBe(true)
  })

  it('denies the dashboard console to reader and unknown roles', () => {
    expect(hasDashboardAdminPermission(UserRole.Reader)).toBe(false)
    expect(hasDashboardAdminPermission('user')).toBe(false)
    expect(hasDashboardAdminPermission(undefined)).toBe(false)
    expect(hasDashboardAdminPermission(null)).toBe(false)
  })
})
