import { UserRole, type UserProfileResponse } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { requireAuthenticatedSession } from '../../utils/storage'

export default defineEventHandler(async (event): Promise<UserProfileResponse> => {
  const { user } = await requireAuthenticatedSession(event)
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: 'User not found' })
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name ?? null,
    role: user.role ?? UserRole.Reader,
    preferredLanguage: user.preferredLanguage ?? null
  }
})
