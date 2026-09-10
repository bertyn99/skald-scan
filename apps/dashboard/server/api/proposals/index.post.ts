import { defineEventHandler, setResponseHeader } from 'h3'

import { submitCatalogProposalBodySchema } from '../../schemas/body'
import { submitCatalogProposal } from '../../services/inbox/tickets'
import {
  assertProposalWriteAllowed,
  createInboxRateLimitStore
} from '../../utils/inbox-rate-limit'
import {
  getCloudflareStorageEnv,
  readValidatedBody,
  requireAuthenticatedSession,
  useDrizzle
} from '../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAuthenticatedSession(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const body = await readValidatedBody(event, submitCatalogProposalBodySchema)
  const env = getCloudflareStorageEnv(event)
  await assertProposalWriteAllowed(
    createInboxRateLimitStore(env.CACHE),
    user.id
  )

  return submitCatalogProposal(useDrizzle(event), user.id, body)
})
