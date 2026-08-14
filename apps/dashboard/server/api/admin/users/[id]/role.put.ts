import { UserRole } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  countEnabledAdmins,
  findUserAdminById,
  findUserPublicById,
  updateUserRole
} from '../../../../queries/auth'
import { useDrizzle, readEventBody, readEventParam, requireAdminRole } from '../../../../utils/storage'

type RoleBody = {
  role?: string
}

const VALID_ROLES: UserRole[] = [UserRole.Admin, UserRole.Reader]

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const userId = readEventParam(event, 'id')
  if (!userId) {
    throw createError({ statusCode: 400, statusMessage: 'User ID is required' })
  }

  const body = await readEventBody<RoleBody>(event)
  const role = body.role?.trim().toLowerCase() as UserRole | undefined

  if (!role || !VALID_ROLES.includes(role)) {
    throw createError({ statusCode: 400, statusMessage: `Role must be one of: ${VALID_ROLES.join(', ')}` })
  }

  const db = useDrizzle(event)

  const existing = await findUserAdminById(db, userId)

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  const demotingAdmin = existing.role === UserRole.Admin
    && role !== UserRole.Admin
    && !existing.disabled

  if (demotingAdmin) {
    const adminCount = await countEnabledAdmins(db)
    if (adminCount <= 1) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Cannot demote the last remaining admin'
      })
    }
  }

  await updateUserRole(db, userId, role)

  const updated = await findUserPublicById(db, userId)

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  return { user: updated }
})
