import {
  AppReportKind,
  CatalogReportKind,
  ImageQuality,
  MangaStatus,
  ReadingMode,
  UserRole
} from '@skald-scan/shared'
import * as z from 'zod'

import {
  nullableTrimmedString,
  optionalEpochMs,
  optionalTrimmedString,
  requiredString
} from './primitives'

export const importMangaBodySchema = z.object({
  sourceId: requiredString('sourceId is required'),
  sourceMangaId: requiredString('sourceMangaId is required'),
  title: optionalTrimmedString,
  coverUrl: z.union([z.string(), z.null()]).optional(),
  status: z.union([z.string(), z.null()]).optional(),
  languages: z.array(z.string()).optional()
})

export const createMangaBodySchema = z.object({
  title: requiredString('title is required'),
  description: optionalTrimmedString,
  coverUrl: optionalTrimmedString,
  author: optionalTrimmedString,
  artist: optionalTrimmedString,
  tags: optionalTrimmedString
})

export const updateMangaBodySchema = z.object({
  title: optionalTrimmedString,
  description: nullableTrimmedString,
  coverUrl: nullableTrimmedString,
  author: nullableTrimmedString,
  artist: nullableTrimmedString,
  tags: nullableTrimmedString,
  status: z.enum(MangaStatus).optional()
}).refine(
  body => Object.values(body).some(value => value !== undefined),
  { error: 'No fields to update' }
)

export const bulkMangaBodySchema = z.object({
  action: z.enum(['delete', 'sync'], { error: 'action and mangaIds are required' }),
  mangaIds: z.array(z.string().min(1)).min(1, 'action and mangaIds are required')
})

export const setMangaLanguagesBodySchema = z.object({
  languages: z.array(z.string(), { error: 'languages must be an array' })
})

export const linkSourceBodySchema = z.object({
  sourceId: requiredString('sourceId is required'),
  sourceMangaId: requiredString('sourceMangaId is required')
})

export const updateSourceSettingsBodySchema = z.object({
  syncPriority: z.number().int().nullable().optional(),
  autoSyncEnabled: z.boolean().optional()
}).refine(
  body => body.syncPriority !== undefined || body.autoSyncEnabled !== undefined,
  { error: 'At least one of syncPriority or autoSyncEnabled is required' }
)

export const createChapterBodySchema = z.object({
  title: optionalTrimmedString,
  chapterNumber: z.number({ error: 'chapterNumber is required' }).finite(),
  language: optionalTrimmedString,
  pagesCount: z.number().int().nonnegative().optional(),
  scanlator: optionalTrimmedString
})

export const updateChapterBodySchema = z.object({
  title: optionalTrimmedString,
  chapterNumber: z.number().finite().optional()
})

export const uploadUrlBodySchema = z.object({
  mangaId: requiredString('mangaId, chapterId, and fileName are required'),
  chapterId: requiredString('mangaId, chapterId, and fileName are required'),
  fileName: requiredString('mangaId, chapterId, and fileName are required')
})

export const uploadZipFieldsSchema = z.object({
  mangaId: requiredString('mangaId, chapterId, and file are required'),
  chapterId: requiredString('mangaId, chapterId, and file are required'),
  fileName: z.string().trim().min(1).default('archive.zip')
})

export const inviteUserBodySchema = z.object({
  email: z.string().trim().min(1, 'email is required').email('Enter a valid email')
})

export const updateUserRoleBodySchema = z.object({
  role: z.string().trim().toLowerCase().pipe(z.enum(UserRole, {
    error: `Role must be one of: ${Object.values(UserRole).join(', ')}`
  }))
})

export const updateUserBodySchema = z.object({
  disabled: z.boolean({ error: 'disabled field is required' })
})

export const recomputePopularityBodySchema = z.object({
  mangaIds: z.array(z.string().min(1)).optional()
})

/** Per HTTP request. The admin UI batches larger jobs (One Piece-scale redownloads). */
export const SYNC_RANGE_MAX_CHAPTERS = 50

export const syncRangeBodySchema = z.object({
  sourceId: requiredString('sourceId is required'),
  fromChapter: z.number().finite().optional(),
  toChapter: z.number().finite().optional(),
  chapterNumbers: z.array(z.number().finite()).optional(),
  chapterIds: z.array(z.string().min(1)).optional(),
  language: optionalTrimmedString
}).superRefine((data, ctx) => {
  const selectedIds = data.chapterIds?.filter(id => id.length > 0) ?? []
  const selectedNumbers = data.chapterNumbers?.filter(n => Number.isFinite(n) && n >= 0) ?? []
  const hasIds = selectedIds.length > 0
  const hasNumbers = selectedNumbers.length > 0

  if (hasIds && selectedIds.length > SYNC_RANGE_MAX_CHAPTERS) {
    ctx.addIssue({
      code: 'custom',
      message: `Too many chapters: max ${SYNC_RANGE_MAX_CHAPTERS} per sync`
    })
    return
  }
  if (hasNumbers && selectedNumbers.length > SYNC_RANGE_MAX_CHAPTERS) {
    ctx.addIssue({
      code: 'custom',
      message: `Too many chapters: max ${SYNC_RANGE_MAX_CHAPTERS} per sync`
    })
    return
  }
  if (hasIds || hasNumbers) {
    return
  }

  if (data.fromChapter === undefined || data.fromChapter < 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['fromChapter'],
      message: 'fromChapter must be a non-negative number'
    })
  }
  if (data.toChapter === undefined || data.toChapter < 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['toChapter'],
      message: 'toChapter must be a non-negative number'
    })
  }
  if (
    data.fromChapter !== undefined
    && data.toChapter !== undefined
    && data.fromChapter > data.toChapter
  ) {
    ctx.addIssue({
      code: 'custom',
      message: 'fromChapter must be less than or equal to toChapter'
    })
  }
})

export const popularityPutBodySchema = z.object({
  popularityHidden: z.boolean().optional(),
  boostFactor: z.number().min(1, 'boostFactor must be between 1 and 10')
    .max(10, 'boostFactor must be between 1 and 10')
    .nullable()
    .optional(),
  boostUntil: z.number().int().nullable().optional(),
  sourceSeedOverride: z.number().min(0, 'sourceSeedOverride must be between 0 and 1')
    .max(1, 'sourceSeedOverride must be between 0 and 1')
    .nullable()
    .optional()
}).refine(
  body => Object.values(body).some(value => value !== undefined),
  { error: 'At least one field is required' }
).superRefine((data, ctx) => {
  if (data.boostUntil != null && data.boostUntil <= Date.now()) {
    ctx.addIssue({
      code: 'custom',
      path: ['boostUntil'],
      message: 'boostUntil must be in the future'
    })
  }
})

export const redownloadChapterBodySchema = z.object({
  sourceId: requiredString('sourceId is required')
})

export const updatePreferencesBodySchema = z.object({
  language: requiredString('Invalid language code')
})

export const upsertProgressBodySchema = z.object({
  mangaId: requiredString('mangaId, chapterId, and lastPageRead are required'),
  chapterId: requiredString('mangaId, chapterId, and lastPageRead are required'),
  lastPageRead: z.number({ error: 'mangaId, chapterId, and lastPageRead are required' }).finite(),
  read: z.boolean().optional(),
  updatedAt: optionalEpochMs,
  scrollPosition: z.number().finite().optional(),
  deviceLabel: optionalTrimmedString
})

export const createCollectionBodySchema = z.object({
  name: requiredString('name is required'),
  description: optionalTrimmedString
})

export const readingPreferencesBodySchema = z.object({
  mangaId: optionalTrimmedString,
  readingMode: z.enum(ReadingMode, { error: 'Invalid readingMode or quality' }),
  quality: z.enum(ImageQuality, { error: 'Invalid readingMode or quality' }),
  precacheEnabled: z.boolean().optional()
})

const looksLikeHttpUrl = (value: string) => /https?:\/\//i.test(value) || /^\s*\w+:\/\//.test(value)

export const submitCatalogProposalBodySchema = z.object({
  title: requiredString('title is required').max(200, 'title is too long').refine(
    value => !looksLikeHttpUrl(value),
    { error: 'Use the title, not a URL' }
  ),
  note: z.string().trim().max(1000, 'note is too long').optional()
})

export const reviewCatalogProposalBodySchema = z.object({
  mangaId: optionalTrimmedString,
  note: z.string().trim().max(1000, 'note is too long').optional()
})

export const submitCatalogReportBodySchema = z.object({
  mangaId: requiredString('mangaId is required'),
  chapterId: optionalTrimmedString,
  kind: z.enum(CatalogReportKind, { error: 'kind is required' }),
  note: z.string().trim().max(1000, 'note is too long').optional()
}).superRefine((data, ctx) => {
  if (data.kind === CatalogReportKind.UnreadableChapter && !data.chapterId) {
    ctx.addIssue({
      code: 'custom',
      path: ['chapterId'],
      message: 'chapterId is required for an unreadable chapter'
    })
  }
  if (data.kind === CatalogReportKind.Other && (!data.note || data.note.length < 8)) {
    ctx.addIssue({
      code: 'custom',
      path: ['note'],
      message: 'Describe the problem in a short note'
    })
  }
})

export const reviewCatalogReportBodySchema = z.object({
  note: z.string().trim().max(1000, 'note is too long').optional()
})

export const submitAppReportBodySchema = z.object({
  kind: z.enum(AppReportKind, { error: 'kind is required' }),
  note: requiredString('Describe what went wrong').min(8, 'Describe the problem in a short note').max(1000, 'note is too long'),
  pagePath: requiredString('pagePath is required').max(300, 'pagePath is too long').refine(
    value => value.startsWith('/') && !value.startsWith('//') && !looksLikeHttpUrl(value),
    { error: 'pagePath must be a reader path' }
  ),
  userAgent: z.string().trim().max(400, 'userAgent is too long').optional(),
  viewport: z.string().trim().regex(/^\d{2,5}x\d{2,5}$/, 'viewport must look like 390x844').optional()
})

export const reviewAppReportBodySchema = z.object({
  note: z.string().trim().max(1000, 'note is too long').optional()
})

const ingestBenchmarkCustomProfileSchema = z.object({
  id: requiredString('Custom profile id is required'),
  label: optionalTrimmedString,
  description: optionalTrimmedString,
  storeOriginal: z.boolean().optional(),
  variantWidths: z.array(z.number().int().positive()).max(3).optional(),
  reencodeOriginalAsWebp: z.boolean().optional(),
  quality: z.number().int().min(1).max(100).optional(),
  method: z.number().int().min(0).max(6).optional()
})

export const ingestStorageBenchmarkBodySchema = z.object({
  profiles: z.array(z.string().min(1)).max(16).optional(),
  customProfiles: z.array(ingestBenchmarkCustomProfileSchema).max(8).optional(),
  pageUrls: z.array(z.string().url()).max(5).optional(),
  chapter: z.object({
    mangaId: requiredString('chapter.mangaId is required'),
    chapterId: requiredString('chapter.chapterId is required'),
    sourceId: optionalTrimmedString,
    pageLimit: z.number().int().min(1).max(10).optional()
  }).optional(),
  sourceChapters: z.array(z.object({
    label: requiredString('sourceChapters[].label is required'),
    sourceId: requiredString('sourceChapters[].sourceId is required'),
    sourceChapterId: requiredString('sourceChapters[].sourceChapterId is required'),
    pageLimit: z.number().int().min(1).max(10).optional()
  })).max(8).optional(),
  persist: z.boolean().optional()
}).superRefine((data, ctx) => {
  const modes = [
    (data.pageUrls?.length ?? 0) > 0,
    Boolean(data.chapter),
    (data.sourceChapters?.length ?? 0) > 0
  ].filter(Boolean).length
  if (modes !== 1) {
    ctx.addIssue({
      code: 'custom',
      message: 'Provide exactly one of pageUrls, chapter, or sourceChapters'
    })
  }
})

export type ImportMangaBody = z.infer<typeof importMangaBodySchema>
export type CreateMangaBody = z.infer<typeof createMangaBodySchema>
export type UpdateMangaBody = z.infer<typeof updateMangaBodySchema>
export type BulkMangaBody = z.infer<typeof bulkMangaBodySchema>
export type SyncRangeBody = z.infer<typeof syncRangeBodySchema>
export type PopularityPutBody = z.infer<typeof popularityPutBodySchema>
export type UpsertProgressBody = z.infer<typeof upsertProgressBodySchema>
export type SubmitCatalogProposalBody = z.infer<typeof submitCatalogProposalBodySchema>
export type ReviewCatalogProposalBody = z.infer<typeof reviewCatalogProposalBodySchema>
export type SubmitCatalogReportBody = z.infer<typeof submitCatalogReportBodySchema>
export type ReviewCatalogReportBody = z.infer<typeof reviewCatalogReportBodySchema>
export type SubmitAppReportBody = z.infer<typeof submitAppReportBodySchema>
export type ReviewAppReportBody = z.infer<typeof reviewAppReportBodySchema>
