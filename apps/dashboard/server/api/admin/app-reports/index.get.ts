import { AppReportStatus } from '@skald-scan/shared'
import { defineEventHandler } from 'h3'

import { adminInboxListQuerySchema } from '../../../schemas/query'
import { listAdminAppReportsInbox } from '../../../services/inbox/tickets'
import { getValidatedQuery, requireAdminRole, useDrizzle } from '../../../utils/storage'

function parseAppReportStatus(value: string | undefined): AppReportStatus | undefined {
  if (!value) return undefined
  switch (value) {
    case AppReportStatus.Pending:
    case AppReportStatus.Resolved:
    case AppReportStatus.Declined:
      return value
    default:
      return undefined
  }
}

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)
  const query = await getValidatedQuery(event, adminInboxListQuerySchema)
  return listAdminAppReportsInbox(
    useDrizzle(event),
    parseAppReportStatus(query.status)
  )
})
