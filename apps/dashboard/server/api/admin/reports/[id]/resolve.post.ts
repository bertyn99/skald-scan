import { defineEventHandler } from 'h3'

import { reviewCatalogReportBodySchema } from '../../../../schemas/body'
import { resolveCatalogReport } from '../../../../services/inbox/tickets'
import {
  readValidatedBody,
  requireAdminRole,
  requireEventParam,
  useDrizzle
} from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  const { user } = await requireAdminRole(event)
  const reportId = requireEventParam(event, 'id')
  const body = await readValidatedBody(event, reviewCatalogReportBodySchema)
  return resolveCatalogReport(useDrizzle(event), user.id, reportId, body.note)
})
