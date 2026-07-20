import { users } from '@skald-scan/shared'
import { desc } from 'drizzle-orm'
import { defineEventHandler } from 'h3'

import { useDrizzle, requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const db = useDrizzle(event)

  // Cap the result set — D1 row limits + JSON serialization cost make unbounded
  // SELECTs unsafe at scale. Admin UI supports cursor pagination when needed.
  const ADMIN_USERS_LIMIT = 200

  const allUsers = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    role: users.role,
    imageUrl: users.imageUrl,
    createdAt: users.createdAt
  })
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(ADMIN_USERS_LIMIT)
    .all()

  return { users: allUsers }
})
