import { defineEventHandler } from 'h3'

import { listAdminUsers } from '../../../queries/auth'
import { useDrizzle, requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const db = useDrizzle(event)

  // Cap the result set — D1 row limits + JSON serialization cost make unbounded
  // SELECTs unsafe at scale. Admin UI supports cursor pagination when needed.
  const ADMIN_USERS_LIMIT = 200

  const allUsers = await listAdminUsers(db, ADMIN_USERS_LIMIT)

  return { users: allUsers }
})
