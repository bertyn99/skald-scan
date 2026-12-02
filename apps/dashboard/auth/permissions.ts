import { UserRole } from '@skald-scan/shared'
import type { AccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultAc, userAc } from 'better-auth/plugins/admin/access'

/**
 * Shared Better Auth admin-plugin access control.
 * Pass the same `ac` + `roles` to `admin()` (server) and `adminClient()` (dashboard client).
 * Reader stays a first-class role — default plugin roles are only `admin` | `user`.
 */
export const dashboardAccessControl = defaultAc as unknown as AccessControl

export const dashboardRoles = {
  [UserRole.Admin]: adminAc,
  [UserRole.Reader]: userAc
}

export const dashboardAdminClientOptions = {
  ac: dashboardAccessControl,
  roles: dashboardRoles
}

/** Permission only the admin role grants. Used for dashboard console access. */
export const DASHBOARD_ADMIN_PERMISSIONS = {
  user: ['list'] as const
}

export function hasDashboardAdminPermission(role: string | undefined | null): boolean {
  if (!role) {
    return false
  }

  const definedRole = dashboardRoles[role as keyof typeof dashboardRoles]
  if (!definedRole) {
    return false
  }

  return definedRole.authorize(DASHBOARD_ADMIN_PERMISSIONS).success
}
