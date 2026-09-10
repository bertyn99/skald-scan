import { CatalogProposalStatus } from '@skald-scan/shared'
import { defineEventHandler } from 'h3'

import { adminInboxListQuerySchema } from '../../../schemas/query'
import { listAdminCatalogProposals } from '../../../services/inbox/tickets'
import { getValidatedQuery, requireAdminRole, useDrizzle } from '../../../utils/storage'

function parseProposalStatus(value: string | undefined): CatalogProposalStatus | undefined {
  if (!value) return undefined
  switch (value) {
    case CatalogProposalStatus.Pending:
    case CatalogProposalStatus.Accepted:
    case CatalogProposalStatus.Linked:
    case CatalogProposalStatus.Declined:
      return value
    default:
      return undefined
  }
}

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const query = await getValidatedQuery(event, adminInboxListQuerySchema)
  return listAdminCatalogProposals(
    useDrizzle(event),
    parseProposalStatus(query.status)
  )
})
