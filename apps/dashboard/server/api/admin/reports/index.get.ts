import { CatalogReportStatus } from '@skald-scan/shared'
import { defineEventHandler } from 'h3'

import { adminInboxListQuerySchema } from '../../../schemas/query'
import { listAdminCatalogReports } from '../../../services/inbox/tickets'
import { getValidatedQuery, requireAdminRole, useDrizzle } from '../../../utils/storage'

function parseReportStatus(value: string | undefined): CatalogReportStatus | undefined {
  if (!value) return undefined
  switch (value) {
    case CatalogReportStatus.Pending:
    case CatalogReportStatus.Resolved:
    case CatalogReportStatus.Declined:
      return value
    default:
      return undefined
  }
}

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const query = await getValidatedQuery(event, adminInboxListQuerySchema)
  return listAdminCatalogReports(
    useDrizzle(event),
    parseReportStatus(query.status)
  )
})
