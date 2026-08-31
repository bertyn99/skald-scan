import { createError, defineEventHandler } from 'h3'

import { insertCollection } from '../../queries/library'
import { useDrizzle, readValidatedBody, requireAuthenticatedSession } from '../../utils/storage'
import { createCollectionBodySchema } from '../../schemas/body'

export default defineEventHandler(async (event) => {
  requireAuthenticatedSession(event)
  const userId = event.context.authSession?.user?.id
  if (!userId) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const body = await readValidatedBody(event, createCollectionBodySchema)
  const name = body.name

  const id = crypto.randomUUID()
  const db = useDrizzle(event)

  await insertCollection(db, {
    id,
    userId,
    name,
    description: body.description?.trim() || null
  })

  return { item: { id, name, description: body.description ?? null } }
})
