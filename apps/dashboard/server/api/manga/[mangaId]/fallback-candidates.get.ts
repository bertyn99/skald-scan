import { manga, processedJobs } from '@skald-scan/shared'
import { and, eq, isNull } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { parseJobErrorFromMetadata } from '../../../utils/format-job-error'
import type { FallbackCandidatePayload } from '../../../utils/fallback-score'
import {
  readEventParam,
  readEventQuery,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

function parseCandidates(metadata: string | null): {
  autoLinked: FallbackCandidatePayload[]
  candidates: FallbackCandidatePayload[]
  libraryDescription: string | null
} {
  if (!metadata) {
    return { autoLinked: [], candidates: [], libraryDescription: null }
  }

  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>
    const autoLinked = Array.isArray(parsed.autoLinked)
      ? parsed.autoLinked as FallbackCandidatePayload[]
      : []
    const candidates = Array.isArray(parsed.candidates)
      ? parsed.candidates as FallbackCandidatePayload[]
      : []
    const libraryDescription = typeof parsed.libraryDescription === 'string'
      ? parsed.libraryDescription
      : null
    return { autoLinked, candidates, libraryDescription }
  } catch {
    return { autoLinked: [], candidates: [], libraryDescription: null }
  }
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const query = readEventQuery(event)
  const jobId = typeof query.jobId === 'string' ? query.jobId.trim() : ''
  if (!jobId) {
    throw createError({ statusCode: 400, statusMessage: 'jobId query parameter is required' })
  }

  const db = useDrizzle(event)

  const mangaRow = await db.select({ id: manga.id })
    .from(manga)
    .where(and(eq(manga.id, mangaId), isNull(manga.deletedAt)))
    .get()

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const job = await db.select({
    status: processedJobs.status,
    metadata: processedJobs.metadata
  })
    .from(processedJobs)
    .where(eq(processedJobs.jobId, jobId))
    .get()

  if (!job) {
    return {
      status: 'queued' as const,
      autoLinked: [] as FallbackCandidatePayload[],
      candidates: [] as FallbackCandidatePayload[],
      libraryDescription: null
    }
  }

  const { autoLinked, candidates, libraryDescription } = parseCandidates(job.metadata)

  if (job.metadata) {
    try {
      const parsed = JSON.parse(job.metadata) as Record<string, unknown>
      if (typeof parsed.mangaId === 'string' && parsed.mangaId !== mangaId) {
        throw createError({ statusCode: 404, statusMessage: 'Job not found for this manga' })
      }
    } catch (error) {
      if (error && typeof error === 'object' && 'statusCode' in error) {
        throw error
      }
    }
  }

  const status = job.status === 'processing'
    ? 'processing' as const
    : job.status === 'completed'
      ? 'completed' as const
      : 'failed' as const

  return {
    status,
    autoLinked,
    candidates,
    libraryDescription,
    error: status === 'failed'
      ? parseJobErrorFromMetadata(job.metadata)
      : undefined
  }
})
