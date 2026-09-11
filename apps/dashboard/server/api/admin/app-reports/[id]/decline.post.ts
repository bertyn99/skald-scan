import { defineEventHandler } from 'h3'

import { reviewAppReportBodySchema } from '../../../../schemas/body'
import { declineAppReport } from '../../../../services/inbox/tickets'
import {
  readValidatedBody,
  requireAdminRole,
  requireEventParam,
  useDrizzle
} from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAdminRole(event)
  const reportId = requireEventParam(event, 'id')
  const body = await readValidatedBody(event, reviewAppReportBodySchema)
  return declineAppReport(useDrizzle(event), user.id, reportId, body.note)
})
