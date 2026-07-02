import { mangaSources, processedJobs } from '@skald-scan/shared'
import { desc, eq } from 'drizzle-orm'
import { defineEventHandler, getQuery } from 'h3'

import { getPrimarySourceRow, useDrizzle, requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const db = useDrizzle(event)
  const query = getQuery(event)
  const statusFilter = typeof query.status === 'string' ? query.status : undefined

  let jobsQuery = db.select({
    jobId: processedJobs.jobId,
    status: processedJobs.status,
    metadata: processedJobs.metadata,
    processedAt: processedJobs.processedAt
  })
    .from(processedJobs)
    .$dynamic()

  if (statusFilter === 'failed' || statusFilter === 'completed' || statusFilter === 'processing') {
    jobsQuery = jobsQuery.where(eq(processedJobs.status, statusFilter))
  }

  const jobs = await jobsQuery
    .orderBy(desc(processedJobs.processedAt))
    .limit(100)
    .all()

  // Resolve the canonical source row for every manga that has at least one source row.
  // getPrimarySourceRow picks isPrimary first, falls back to most recently synced.
  const mangaIds = await db.selectDistinct({ mangaId: mangaSources.mangaId })
    .from(mangaSources)
    .all()

  const syncErrors: Array<{ mangaId: string, lastError: string | null, syncStatus: string | null }> = []
  for (const { mangaId } of mangaIds) {
    const sourceRow = await getPrimarySourceRow(db, mangaId)
    if (sourceRow) {
      syncErrors.push({
        mangaId: sourceRow.mangaId,
        lastError: sourceRow.lastError,
        syncStatus: sourceRow.syncStatus
      })
    }
  }

  return {
    jobs: jobs.map(job => ({
      jobId: job.jobId,
      status: job.status,
      metadata: job.metadata,
      processedAt: job.processedAt
    })),
    syncErrors: syncErrors.filter(s => s.lastError)
  }
})
