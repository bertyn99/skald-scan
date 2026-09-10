import * as z from 'zod'

import {
  queryBooleanFlag,
  queryClampedInt,
  queryInt,
  queryString,
  requiredQueryString
} from './primitives'

const CATALOG_DEFAULT_LIMIT = 100
const CHAPTERS_DEFAULT_LIMIT = 200
const CHAPTERS_MAX_LIMIT = 500
const SEARCH_DEFAULT_LIMIT = 5
const SEARCH_MAX_LIMIT = 10
const MANGADEX_SEARCH_DEFAULT_LIMIT = 20
const BROWSE_DEFAULT_LIMIT = 100
const BROWSE_MAX_LIMIT = 1000
const BACKFILL_SEEDS_MAX = 20
const BACKFILL_TAXONOMY_DEFAULT_LIMIT = 500

export const catalogListQuerySchema = z.object({
  limit: queryInt(CATALOG_DEFAULT_LIMIT).refine(
    n => n >= 1 && n <= CATALOG_DEFAULT_LIMIT,
    { error: `limit must be between 1 and ${CATALOG_DEFAULT_LIMIT}` }
  ),
  offset: queryInt(0).refine(n => n >= 0, { error: 'offset must be 0 or greater' }),
  q: queryString(),
  status: queryString(),
  genre: queryString(),
  category: queryString(),
  sort: queryString()
})

export const sourceSearchQuerySchema = z.object({
  q: requiredQueryString('Query parameter "q" is required'),
  limit: queryClampedInt(SEARCH_DEFAULT_LIMIT, 1, SEARCH_MAX_LIMIT)
})

export const mangaDexSearchQuerySchema = z.object({
  q: requiredQueryString('Query parameter "q" is required'),
  limit: queryInt(MANGADEX_SEARCH_DEFAULT_LIMIT)
})

export const storagePreviewQuerySchema = z.object({
  key: requiredQueryString('key query parameter is required'),
  w: z.unknown().optional(),
  q: z.unknown().optional(),
  f: queryString(),
  fit: queryString()
})

export const storageBrowseQuerySchema = z.object({
  prefix: queryString(),
  cursor: queryString(),
  limit: queryClampedInt(BROWSE_DEFAULT_LIMIT, 1, BROWSE_MAX_LIMIT)
})

export const libraryListQuerySchema = z.object({
  sort: queryString()
})

export const readingProgressQuerySchema = z.object({
  chapterId: queryString()
})

export const engagementQuerySchema = z.object({
  mangaIds: z.unknown().optional()
})

export const chaptersListQuerySchema = z.object({
  limit: queryInt(CHAPTERS_DEFAULT_LIMIT)
    .transform(n => Math.min(n, CHAPTERS_MAX_LIMIT))
    .refine(n => n >= 1, { error: 'limit must be at least 1' }),
  offset: queryInt(0).refine(n => n >= 0, { error: 'offset must be 0 or greater' }),
  lang: queryString()
})

export const chapterProgressQuerySchema = z.object({
  ids: requiredQueryString('ids query parameter is required')
    .transform(value => [...new Set(
      value.split(',').map(id => id.trim()).filter(Boolean)
    )])
    .refine(ids => ids.length > 0 && ids.length <= 50, {
      error: 'ids must contain 1–50 chapter ids'
    })
})

export const fallbackCandidatesQuerySchema = z.object({
  jobId: requiredQueryString('jobId query parameter is required')
})

export const externalCoverQuerySchema = z.object({
  url: requiredQueryString('url query parameter is required')
})

export const backfillSeedsQuerySchema = z.object({
  limit: queryClampedInt(BACKFILL_SEEDS_MAX, 1, BACKFILL_SEEDS_MAX),
  offset: queryInt(0).refine(n => n >= 0, { error: 'offset must be 0 or greater' })
})

export const backfillTaxonomyQuerySchema = z.object({
  force: queryBooleanFlag(),
  limit: queryInt(BACKFILL_TAXONOMY_DEFAULT_LIMIT),
  offset: queryInt(0)
})

export const adminInboxListQuerySchema = z.object({
  status: queryString()
})

export type CatalogListQuery = z.infer<typeof catalogListQuerySchema>
export type StoragePreviewQuery = z.infer<typeof storagePreviewQuerySchema>
export type StorageBrowseQuery = z.infer<typeof storageBrowseQuerySchema>
export type AdminInboxListQuery = z.infer<typeof adminInboxListQuerySchema>
