import { defineEventHandler } from 'h3'

import { reviewAppReportBodySchema } from '../../../../schemas/body'
import { resolveAppReport } from '../../../../services/inbox/tickets'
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
  return resolveAppReport(useDrizzle(event), user.id, reportId, body.note)
})
