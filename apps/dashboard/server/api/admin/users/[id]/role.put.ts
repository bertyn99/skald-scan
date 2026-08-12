import { users, UserRole } from '@skald-scan/shared'
import { and, count, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { useDrizzle, readEventBody, readEventParam, requireAdminRole } from '../../../../utils/storage'

type RoleBody = {
  role?: string
}

const VALID_ROLES = ['admin', 'reader']

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const userId = readEventParam(event, 'id')
  if (!userId) {
    throw createError({ statusCode: 400, statusMessage: 'User ID is required' })
  }

  const body = await readEventBody<RoleBody>(event)
  const role = body.role?.trim().toLowerCase()

  if (!role || !VALID_ROLES.includes(role)) {
    throw createError({ statusCode: 400, statusMessage: `Role must be one of: ${VALID_ROLES.join(', ')}` })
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

  const demotingAdmin = existing.role === UserRole.Admin
    && role !== UserRole.Admin
    && !existing.disabled

  if (demotingAdmin) {
    const adminCountRow = await db.select({ count: count() })
      .from(users)
      .where(and(eq(users.role, UserRole.Admin), eq(users.disabled, false)))
      .get()
    if ((Number(adminCountRow?.count) || 0) <= 1) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Cannot demote the last remaining admin'
      })
    }
  }

  await db.update(users).set({ role }).where(eq(users.id, userId)).run()

  const updated = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    role: users.role
  })
    .from(users)
    .where(eq(users.id, userId))
    .get()

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  return { user: updated }
})
