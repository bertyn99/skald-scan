import { defineEventHandler, setResponseHeader } from 'h3'

import { submitCatalogReportBodySchema } from '../../schemas/body'
import { submitCatalogReport } from '../../services/inbox/tickets'
import {
  assertReportWriteAllowed,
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

  const body = await readValidatedBody(event, submitCatalogReportBodySchema)
  const env = getCloudflareStorageEnv(event)
  await assertReportWriteAllowed(
    createInboxRateLimitStore(env.CACHE),
    user.id,
    body.mangaId
  )

  return submitCatalogReport(useDrizzle(event), user.id, {
    mangaId: body.mangaId,
    chapterId: body.chapterId,
    kind: body.kind,
    note: body.note
  })
})
