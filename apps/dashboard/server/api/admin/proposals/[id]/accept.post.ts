import { createError, defineEventHandler } from 'h3'

import { reviewCatalogProposalBodySchema } from '../../../../schemas/body'
import { acceptCatalogProposal } from '../../../../services/inbox/tickets'
import {
  readValidatedBody,
  requireAdminRole,
  requireEventParam,
  useDrizzle
} from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAdminRole(event)
  const proposalId = requireEventParam(event, 'id')
  const body = await readValidatedBody(event, reviewCatalogProposalBodySchema)
  if (!body.mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }
  return acceptCatalogProposal(useDrizzle(event), user.id, proposalId, body.mangaId, body.note)
})
