import { defineEventHandler, setResponseHeader } from 'h3'

import { submitAppReportBodySchema } from '../../schemas/body'
import { submitAppReport } from '../../services/inbox/tickets'
import {
  assertAppReportWriteAllowed,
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

  const body = await readValidatedBody(event, submitAppReportBodySchema)
  const env = getCloudflareStorageEnv(event)
  await assertAppReportWriteAllowed(
    createInboxRateLimitStore(env.CACHE),
    user.id
  )

  return submitAppReport(useDrizzle(event), user.id, {
    kind: body.kind,
    note: body.note,
    pagePath: body.pagePath,
    userAgent: body.userAgent,
    viewport: body.viewport
  })
})
