import { processedJobs } from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
import { createError, defineEventHandler, setResponseHeader } from 'h3'

import {
  jobTypeLabel,
  parseJobMetadata
} from '../../../../utils/parse-job-metadata'
import {
  readEventParam,
  requireAdminRole,
  useDrizzle
} from '../../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  const jobId = readEventParam(event, 'jobId')
  if (!jobId) {
    throw createError({ statusCode: 400, statusMessage: 'jobId is required' })
  }

  const db = useDrizzle(event)
  const row = await db.select({
    jobId: processedJobs.jobId,
    status: processedJobs.status,
    metadata: processedJobs.metadata,
    processedAt: processedJobs.processedAt,
    claimedAt: processedJobs.claimedAt
  })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Job not found' })
  }

  const parsed = parseJobMetadata(row.metadata, row.status)
  const popularityTypes = new Set([
    'backfill-taxonomy',
    'refresh-source-seed',
    'recompute-manga-scores'
  ])
  if (!popularityTypes.has(parsed.type)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Job is not a popularity maintenance job'
    })
  }

  return {
    jobId: row.jobId,
    status: row.status,
    type: parsed.type,
    typeLabel: jobTypeLabel(parsed.type),
    mangaId: parsed.mangaId ?? null,
    error: parsed.error ?? null,
    detail: parsed.detail ?? null,
    processedAt: row.processedAt?.getTime() ?? null,
    claimedAt: row.claimedAt?.getTime() ?? null
  }
})
