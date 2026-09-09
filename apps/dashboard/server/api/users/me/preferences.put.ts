import { createError, defineEventHandler } from 'h3'

import { updateUserPreferredLanguage } from '../../../queries/auth'
import { useDrizzle, readValidatedBody, requireAuthenticatedSession } from '../../../utils/storage'
import { isValidLanguageCode } from '../../../utils/language'
import { updatePreferencesBodySchema } from '../../../schemas/body'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  const body = await readValidatedBody(event, updatePreferencesBodySchema)
  const lang = body.language

  if (typeof lang !== 'string' || !isValidLanguageCode(lang)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid language code' })
  }

  const userId = user.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'User not found' })
  }

  // preferredLanguage is a simple preference column (no auth/security
  // implications). Direct DB write is safe and avoids the complexity of
  // Better Auth's strict endpoint context shape. The field is registered in
  // additionalFields (input: false) so it cannot be set via signUp, but the
  // client-side session still surfaces it on the next getSession call.
  const db = useDrizzle(event)
  await updateUserPreferredLanguage(db, userId, lang)
  await refreshSessionCookieCache(event)

  return { language: lang }
})
