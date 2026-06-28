import { users } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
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

  await db.update(users).set({ disabled: body.disabled }).where(eq(users.id, userId)).run()

  const updated = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    role: users.role,
    disabled: users.disabled,
  })
    .from(users)
    .where(eq(users.id, userId))
    .get()

  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  return { user: updated }
})
