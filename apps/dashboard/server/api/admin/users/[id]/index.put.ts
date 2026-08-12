import { users, UserRole } from '@skald-scan/shared'
import { and, count, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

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

  const existing = await db.select({
    id: users.id,
    role: users.role,
    disabled: users.disabled
  })
    .from(users)
    .where(eq(users.id, userId))
    .get()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  const disablingAdmin = body.disabled === true
    && existing.role === UserRole.Admin
    && !existing.disabled

  if (disablingAdmin) {
    const adminCountRow = await db.select({ count: count() })
      .from(users)
      .where(and(eq(users.role, UserRole.Admin), eq(users.disabled, false)))
      .get()
    if ((Number(adminCountRow?.count) || 0) <= 1) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Cannot disable the last remaining admin'
      })
    }
  }

  await db.update(users).set({ disabled: body.disabled }).where(eq(users.id, userId)).run()

  const updated = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    role: users.role,
    disabled: users.disabled
  })
    .from(users)
    .where(eq(users.id, userId))
    .get()

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  return { user: updated }
})
