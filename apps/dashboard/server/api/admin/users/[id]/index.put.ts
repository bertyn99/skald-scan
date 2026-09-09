import { UserRole } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  countEnabledAdmins,
  findUserAdminById,
  findUserUpdatedById,
  updateUserDisabled
} from '../../../../queries/auth'
import { useDrizzle, readValidatedBody, requireEventParam, requireAdminRole } from '../../../../utils/storage'
import { updateUserBodySchema } from '../../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const userId = requireEventParam(event, 'id')
  const body = await readValidatedBody(event, updateUserBodySchema)

  const db = useDrizzle(event)

  const existing = await findUserAdminById(db, userId)

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  const disablingAdmin = body.disabled === true
    && existing.role === UserRole.Admin
    && !existing.disabled

  if (disablingAdmin) {
    const adminCount = await countEnabledAdmins(db)
    if (adminCount <= 1) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Cannot disable the last remaining admin'
      })
    }
  }

  await updateUserDisabled(db, userId, body.disabled)

  const updated = await findUserUpdatedById(db, userId)

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  return { user: updated }
})
