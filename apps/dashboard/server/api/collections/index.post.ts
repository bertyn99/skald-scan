import { defineEventHandler } from 'h3'

import { insertCollection } from '../../queries/library'
import { useDrizzle, readValidatedBody, requireAuthenticatedSession } from '../../utils/storage'
import { createCollectionBodySchema } from '../../schemas/body'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  const userId = user.id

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
