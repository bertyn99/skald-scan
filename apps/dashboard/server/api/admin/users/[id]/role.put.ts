import { UserRole } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  countEnabledAdmins,
  findUserAdminById,
  findUserPublicById,
  updateUserRole
} from '../../../../queries/auth'
import { useDrizzle, readValidatedBody, requireEventParam, requireAdminRole } from '../../../../utils/storage'
import { updateUserRoleBodySchema } from '../../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const userId = requireEventParam(event, 'id')
  const { role } = await readValidatedBody(event, updateUserRoleBodySchema)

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
