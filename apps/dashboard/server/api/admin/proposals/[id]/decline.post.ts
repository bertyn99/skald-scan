import { defineEventHandler } from 'h3'

import { reviewCatalogProposalBodySchema } from '../../../../schemas/body'
import { declineCatalogProposal } from '../../../../services/inbox/tickets'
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
  return declineCatalogProposal(useDrizzle(event), user.id, proposalId, body.note)
})
