import { UserRole } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import {
  countEnabledAdmins,
  findUserAdminById,
  findUserUpdatedById,
  updateUserDisabled
} from '../../../../queries/auth'
import { useDrizzle, readEventBody, readEventParam, requireAdminRole } from '../../../../utils/storage'

type UpdateUserBody = {
  disabled?: boolean
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const userId = readEventParam(event, 'id')
  if (!userId) {
    throw createError({ statusCode: 400, statusMessage: 'User ID is required' })
  }

  const body = await readEventBody<UpdateUserBody>(event)

  if (body.disabled === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'disabled field is required' })
  }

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
