import { createError, defineEventHandler } from 'h3'

import { findProcessedJobById } from '../../../queries/jobs'
import { findLiveMangaId } from '../../../queries/manga'
import { parseJobErrorFromMetadata } from '../../../utils/format-job-error'
import type { FallbackCandidatePayload } from '@skald-scan/sources'
import { sourceDescriptor } from '../../../utils/sources'
import {
  readEventParam,
  readEventQuery,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

function normalizeCandidate(raw: Record<string, unknown>): FallbackCandidatePayload {
  const sourceId = String(raw.sourceId ?? '')
  return {
    sourceId,
    sourceName: typeof raw.sourceName === 'string' && raw.sourceName.trim()
      ? raw.sourceName
      : (sourceDescriptor(sourceId)?.name ?? sourceId),
    sourceMangaId: String(raw.sourceMangaId ?? ''),
    title: String(raw.title ?? ''),
    description: typeof raw.description === 'string' ? raw.description : null,
    descriptionSource: raw.descriptionSource === 'search'
      || raw.descriptionSource === 'detail'
      || raw.descriptionSource === 'missing'
      ? raw.descriptionSource
      : 'missing',
    coverUrl: typeof raw.coverUrl === 'string' ? raw.coverUrl : null,
    chapterCount: typeof raw.chapterCount === 'number' ? raw.chapterCount : null,
    score: Number(raw.score ?? 0),
    titleScore: Number(raw.titleScore ?? 0),
    descriptionScore: Number(raw.descriptionScore ?? 0),
    tier: raw.tier === 'high' || raw.tier === 'mid' || raw.tier === 'low'
      ? raw.tier
      : 'mid',
    reason: String(raw.reason ?? '')
  }
}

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
      ? parsed.autoLinked.map(row => normalizeCandidate(row as Record<string, unknown>))
      : []
    const candidates = Array.isArray(parsed.candidates)
      ? parsed.candidates.map(row => normalizeCandidate(row as Record<string, unknown>))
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

  const mangaRow = await findLiveMangaId(db, mangaId)

  if (!mangaRow) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  const job = await findProcessedJobById(db, jobId)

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
